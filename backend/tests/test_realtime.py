"""The real thing: Uvicorn on a socket, a WebSocket client, Redis pub/sub in between."""
import asyncio
import json
from contextlib import asynccontextmanager

import pytest
import uvicorn
from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed

from app.core import sessions
from app.services import realtime
from tests import marketplace
from tests.marketplace import API, answer, new_proposal, notification_types, offer, ok

market = marketplace.market


@pytest.fixture
async def server(app):
    # Lifespan off: it would close the database and Redis clients that the other tests share.
    config = uvicorn.Config(app, host="127.0.0.1", port=0, lifespan="off", log_level="warning")
    server = uvicorn.Server(config)
    await realtime.hub.start()
    task = asyncio.create_task(server.serve())
    while not server.started:  # noqa: ASYNC110
        await asyncio.sleep(0.01)
    yield f"ws://127.0.0.1:{server.servers[0].sockets[0].getsockname()[1]}"
    server.should_exit = True
    await task
    await realtime.hub.stop()


@pytest.fixture
def join(server, session_client_for):
    @asynccontextmanager
    async def open_(user, room_id: str, origin: str | None = "https://localhost", http=None):
        http = http or await session_client_for(user)
        cookie = f"{sessions.COOKIE}={http.cookies.get(sessions.COOKIE)}"
        async with connect(f"{server}{API}/ws/negotiations/{room_id}", origin=origin, additional_headers={"Cookie": cookie}) as ws:
            yield ws

    return open_


async def until(ws, type_: str, match=lambda data: True) -> dict:
    async with asyncio.timeout(5):
        while True:
            received = json.loads(await ws.recv())
            if received["type"] == type_ and match(received.get("data")):
                return received.get("data")


async def close_code(ws) -> int:
    async with asyncio.timeout(5):
        with pytest.raises(ConnectionClosed) as closed:
            while True:
                await ws.recv()
    return closed.value.rcvd.code


async def test_two_people_talk_and_agree(market, join, redis):
    room = await market.room()
    both = {str(market.client_user.id), str(market.freelancer_user.id)}
    async with join(market.client_user, room["id"]) as client:
        await until(client, "presence", lambda d: d["online_user_ids"] == [str(market.client_user.id)])
        async with join(market.freelancer_user, room["id"]) as freelancer:
            for ws in (client, freelancer):
                await until(ws, "presence", lambda d: set(d["online_user_ids"]) == both)
            await client.send(json.dumps({"type": "ping"}))
            await until(client, "pong")

            await client.send(json.dumps({"type": "message", "body": "Hello there"}))
            for ws in (client, freelancer):
                message = await until(ws, "message")
                assert message["body"] == "Hello there" and message["sender"]["id"] == str(market.client_user.id)
            stored = (await ok(await market.freelancer.get(f"{API}/negotiations/{room['id']}")))["messages"]
            assert stored == [message]
            # Reading along in the room, so no notification about the message.
            assert "negotiation_message" not in await notification_types(market.freelancer)

            first = await offer(market.freelancer, room["id"], amount=2300, is_final=False)
            assert (await until(client, "offer"))["id"] == first["id"]
            final = await offer(market.client, room["id"])
            assert (await until(client, "offer", lambda d: d["id"] == first["id"]))["status"] == "superseded"
            await until(client, "offer", lambda d: d["id"] == final["id"] and d["status"] == "pending")
            agreed = await ok(await answer(market.freelancer, final))
            await until(client, "offer", lambda d: d["id"] == final["id"] and d["status"] == "accepted")
            status = await until(client, "status")
            assert status == {"status": "agreed", "contract_id": agreed["contract_id"]}

            await client.send(json.dumps({"type": "message", "body": "One more thing"}))
            assert (await until(client, "error"))["code"] == "negotiation_closed"
        await until(client, "presence", lambda d: d["online_user_ids"] == [str(market.client_user.id)])
    async with asyncio.timeout(5):  # the server cleans up just after the client has gone
        while await realtime.online_user_ids(redis, room["id"]):  # noqa: ASYNC110
            await asyncio.sleep(0.01)


async def test_losing_room_hears_that_it_was_cancelled(market, join, make_user, client_for):
    room = await market.room()
    rival = await make_user("freelancer")
    proposal = await new_proposal(client_for(rival), room["project"]["id"])
    other = await ok(await market.client.post(f"{API}/proposals/{proposal['id']}/invite"))
    async with join(rival, other["id"]) as ws:
        await until(ws, "presence")
        await ok(await answer(market.freelancer, await offer(market.client, room["id"])))
        assert await until(ws, "status") == {"status": "cancelled", "contract_id": None}


async def test_outsiders_are_turned_away(market, join, make_user, server):
    room = await market.room()
    async with join(await make_user("freelancer"), room["id"]) as ws:
        assert await close_code(ws) == 4404
    async with join(await make_user("admin"), room["id"]) as ws:
        assert await close_code(ws) == 4403
    async with connect(f"{server}{API}/ws/negotiations/{room['id']}", origin="https://localhost") as ws:
        assert await close_code(ws) == 4401


@pytest.mark.parametrize("origin", ["https://evil.example", None])
async def test_origin_is_checked_even_for_a_party(market, join, origin):
    room = await market.room()
    async with join(market.client_user, room["id"], origin=origin) as ws:
        assert await close_code(ws) == 4403


async def test_bad_frames(market, join, monkeypatch):
    room = await market.room()
    async with join(market.client_user, room["id"]) as ws:
        for bad in ("not json", "[]", '{"type": "offer"}', '{"type": "message"}', '{"type": "message", "body": ""}',
                    json.dumps({"type": "message", "body": "x" * 2001}), json.dumps({"type": "message", "body": "a", "sender_id": "b"}),
                    b"\x00\x01"):
            await ws.send(bad)
            assert (await until(ws, "error"))["code"] == "invalid_message"
        await ws.send("x" * (realtime.MAX_FRAME_BYTES + 1))
        assert await close_code(ws) == 1009
    async with join(market.client_user, room["id"]) as ws:
        for _ in range(realtime.MAX_BAD_FRAMES):
            await ws.send("nonsense")
        assert await close_code(ws) == 1008


async def test_socket_messages_share_the_rate_limit(market, join):
    room = await market.room()
    async with join(market.client_user, room["id"]) as ws:
        for _ in range(31):
            await ws.send(json.dumps({"type": "message", "body": "hi"}))
        assert (await until(ws, "error"))["code"] == "rate_limited"
    assert len((await ok(await market.client.get(f"{API}/negotiations/{room['id']}")))["messages"]) == 30


async def test_logout_silences_an_open_socket(market, join, session_client_for, redis):
    room = await market.room()
    http = await session_client_for(market.client_user)
    async with join(market.client_user, room["id"], http=http) as ws:
        await until(ws, "presence")
        await redis.delete(*[k async for k in redis.scan_iter("*sess*")])
        await ws.send(json.dumps({"type": "message", "body": "still here?"}))
        assert await close_code(ws) == 4401
    assert (await ok(await market.client.get(f"{API}/negotiations/{room['id']}")))["messages"] == []


async def test_heartbeat_closes_an_idle_socket_after_logout(market, join, redis, monkeypatch):
    monkeypatch.setattr(realtime, "HEARTBEAT_SECONDS", 0.05)
    room = await market.room()
    async with join(market.client_user, room["id"]) as ws:
        await until(ws, "presence")
        await redis.delete(*[k async for k in redis.scan_iter("*sess*")])
        assert await close_code(ws) == 4401


async def test_presence_of_a_crashed_worker_expires(market, join, redis, monkeypatch):
    monkeypatch.setattr(realtime, "HEARTBEAT_SECONDS", 0.05)
    room = await market.room()
    ghost = str(market.freelancer_user.id)
    key = realtime._presence_key(room["id"])
    async with join(market.client_user, room["id"]) as ws:
        await until(ws, "presence")
        await redis.zadd(key, {f"{ghost}:gone": 1})
        assert ghost not in await realtime.online_user_ids(redis, room["id"])
        await until(ws, "presence", lambda d: d["online_user_ids"] == [str(market.client_user.id)])


async def test_no_database_connection_is_held_by_idle_sockets(market, join, server):
    from app.core.db import engine

    room = await market.room()
    async with join(market.client_user, room["id"]) as one, join(market.freelancer_user, room["id"]) as two:
        await until(one, "presence")
        await until(two, "presence")
        assert engine.pool.checkedout() == 0
