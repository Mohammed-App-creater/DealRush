"""WebSocket fan-out for negotiation rooms.

Every worker subscribes to the same Redis channels, so an event reaches a socket no matter which worker holds it. Only
the open sockets themselves live in memory. The database stays the truth: a client that missed something refetches.
"""
import asyncio
import json
import logging
import time
import uuid
from collections import defaultdict
from collections.abc import Awaitable, Callable
from contextlib import suppress
from uuid import UUID

from pydantic import BaseModel, ValidationError
from redis.asyncio import Redis
from redis.exceptions import RedisError
from starlette.websockets import WebSocket, WebSocketState

from app.core import redis as redis_core
from app.core.errors import AppError
from app.schemas.negotiations import MessageCreate

log = logging.getLogger(__name__)

CHANNEL = "negotiation:"
MAX_FRAME_BYTES = 10_000  # 2000 characters of up to 4 bytes, plus the envelope
MAX_BAD_FRAMES = 10
QUEUE_SIZE = 100
HEARTBEAT_SECONDS = 20
PRESENCE_TTL = 50  # survives one missed heartbeat, then a crashed worker's users go offline

# (negotiation id, event), collected during a transaction and published once it is committed.
Events = list[tuple[UUID, dict]]


def event(type_: str, data: BaseModel | dict) -> dict:
    return {"type": type_, "data": data.model_dump(mode="json") if isinstance(data, BaseModel) else data}


async def publish(redis: Redis, events: Events) -> None:
    """Call only after commit. A lost event is not a lost write, so Redis trouble must not fail the request."""
    try:
        for negotiation_id, payload in events:
            await redis.publish(f"{CHANNEL}{negotiation_id}", json.dumps(payload))
    except RedisError:
        log.exception("Could not publish negotiation events")


# --- presence: a sorted set per room, member "user:connection", score = when it expires ---

def _presence_key(negotiation_id: UUID) -> str:
    return f"presence:{negotiation_id}"


async def online_user_ids(redis: Redis, negotiation_id: UUID) -> list[str]:
    members = await redis.zrangebyscore(_presence_key(negotiation_id), time.time(), "+inf")
    return sorted({m.split(":")[0] for m in members})


async def _touch_presence(redis: Redis, negotiation_id: UUID, member: str) -> bool:
    """Refreshes one connection. True when somebody else's entry ran out, so the room should be told."""
    key = _presence_key(negotiation_id)
    async with redis.pipeline(transaction=True) as pipe:
        pipe.zremrangebyscore(key, "-inf", time.time())
        pipe.zadd(key, {member: time.time() + PRESENCE_TTL})
        pipe.expire(key, PRESENCE_TTL * 2)
        removed, *_ = await pipe.execute()
    return removed > 0


async def _announce_presence(redis: Redis, negotiation_id: UUID) -> None:
    # Only a signal. Each worker reads the list on delivery, so two people joining at once cannot leave a stale list.
    await publish(redis, [(negotiation_id, {"type": "presence"})])


class Connection:
    """One socket. All sends go through a bounded queue, so one slow reader never holds up the others."""

    def __init__(self, ws: WebSocket):
        self.ws = ws
        self.queue: asyncio.Queue[str | tuple[int, str]] = asyncio.Queue(QUEUE_SIZE)
        self.busy = asyncio.Lock()

    def send(self, text: str) -> None:
        if self.queue.full():
            self.close(1013, "too slow")
        else:
            self.queue.put_nowait(text)

    def close(self, code: int, reason: str = "") -> None:
        """Ends the writer, which ends the connection. Unsent events are dropped; the client refetches."""
        while not self.queue.empty():
            self.queue.get_nowait()
        self.queue.put_nowait((code, reason))

    async def write_loop(self) -> tuple[int, str]:
        while True:
            item = await self.queue.get()
            if isinstance(item, tuple):
                return item
            await self.ws.send_text(item)


class Hub:
    def __init__(self) -> None:
        self._rooms: dict[UUID, set[Connection]] = defaultdict(set)
        self._task: asyncio.Task | None = None

    async def start(self) -> None:
        ready = asyncio.Event()
        self._task = asyncio.create_task(self._listen(ready), name="realtime-hub")
        # Bounded: the API must still come up, and report itself unready, while Redis is down.
        with suppress(TimeoutError):
            await asyncio.wait_for(ready.wait(), 5)

    async def stop(self) -> None:
        self._close_all(1001, "server shutting down")
        if self._task:
            self._task.cancel()
            with suppress(asyncio.CancelledError):
                await self._task
            self._task = None

    def _close_all(self, code: int, reason: str) -> None:
        for room in self._rooms.values():
            for connection in room:
                connection.close(code, reason)

    async def _listen(self, ready: asyncio.Event) -> None:
        while True:
            try:
                redis = redis_core.redis_client
                async with redis.pubsub(ignore_subscribe_messages=True) as pubsub:
                    await pubsub.psubscribe(f"{CHANNEL}*")
                    await pubsub.ping()
                    ready.set()
                    async for message in pubsub.listen():
                        if message["type"] == "pmessage":
                            await self._deliver(redis, message["channel"], message["data"])
            except (RedisError, OSError):
                log.exception("Realtime subscription lost, reconnecting")
                # Events may have been missed: make clients reconnect, which makes them refetch.
                self._close_all(1012, "resync")
                await asyncio.sleep(1)

    async def _deliver(self, redis: Redis, channel: str, text: str) -> None:
        try:
            negotiation_id = UUID(channel.removeprefix(CHANNEL))
            room = self._rooms.get(negotiation_id)
            if not room:
                return
            if json.loads(text)["type"] == "presence":
                text = json.dumps(event("presence", {"online_user_ids": await online_user_ids(redis, negotiation_id)}))
            for connection in tuple(room):
                connection.send(text)
        except (ValueError, KeyError, TypeError):
            log.exception("Ignored a malformed realtime event")

    async def serve(
        self,
        ws: WebSocket,
        redis: Redis,
        negotiation_id: UUID,
        user_id: UUID,
        on_message: Callable[[str], Awaitable[None]],
        still_valid: Callable[[], Awaitable[bool]],
    ) -> None:
        """Runs an accepted, authorised socket until it ends. `on_message` does the write and publishes the result."""
        connection = Connection(ws)
        member = f"{user_id}:{uuid.uuid4().hex}"
        room = self._rooms[negotiation_id]
        room.add(connection)
        tasks: list[asyncio.Task] = []
        try:
            await _touch_presence(redis, negotiation_id, member)
            await _announce_presence(redis, negotiation_id)
            writer = asyncio.create_task(connection.write_loop())
            reader = asyncio.create_task(self._read_loop(connection, on_message, still_valid))
            heartbeat = asyncio.create_task(self._heartbeat(redis, negotiation_id, member, still_valid))
            tasks = [writer, reader, heartbeat]
            done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            code, reason = 1000, ""
            for task in done:
                if error := task.exception():
                    # A send on a connection that just went away is normal; anything else is worth a log line.
                    if not isinstance(error, RuntimeError | OSError) and type(error).__name__ != "WebSocketDisconnect":
                        log.error("Negotiation socket failed", exc_info=error)
                    code, reason = 1011, "internal error"
                elif result := task.result():
                    code, reason = result
            # A message being stored is allowed to finish and be published before the reader is cancelled.
            with suppress(TimeoutError):
                await asyncio.wait_for(connection.busy.acquire(), 5)
            if ws.application_state == WebSocketState.CONNECTED and ws.client_state == WebSocketState.CONNECTED:
                with suppress(RuntimeError, OSError):
                    await ws.close(code, reason)
        finally:
            room.discard(connection)
            if not room and self._rooms.get(negotiation_id) is room:
                del self._rooms[negotiation_id]
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            with suppress(RedisError):
                await redis.zrem(_presence_key(negotiation_id), member)
                await _announce_presence(redis, negotiation_id)

    async def _heartbeat(
        self, redis: Redis, negotiation_id: UUID, member: str, still_valid: Callable[[], Awaitable[bool]]
    ) -> tuple[int, str]:
        while True:
            await asyncio.sleep(HEARTBEAT_SECONDS)
            if not await still_valid():
                return 4401, "session ended"
            if await _touch_presence(redis, negotiation_id, member):
                await _announce_presence(redis, negotiation_id)

    async def _read_loop(
        self, connection: Connection, on_message: Callable[[str], Awaitable[None]], still_valid: Callable[[], Awaitable[bool]]
    ) -> tuple[int, str]:
        bad_frames = 0

        def refuse(code: str, message: str) -> None:
            connection.send(json.dumps(event("error", {"code": code, "message": message})))

        while True:
            frame = await connection.ws.receive()
            if frame["type"] == "websocket.disconnect":
                return 1000, ""
            text = frame.get("text")
            if len(text.encode() if text is not None else frame.get("bytes") or b"") > MAX_FRAME_BYTES:
                return 1009, "message too large"
            try:
                data = json.loads(text) if text is not None else None
                kind = data.get("type") if isinstance(data, dict) else None
                if kind == "ping":
                    connection.send('{"type": "pong"}')
                    continue
                if kind != "message":
                    raise ValueError("unknown type")
                body = MessageCreate.model_validate({k: v for k, v in data.items() if k != "type"}).body
            except (ValidationError, ValueError, RecursionError):
                bad_frames += 1
                if bad_frames >= MAX_BAD_FRAMES:
                    return 1008, "too many invalid messages"
                refuse("invalid_message", "Messages must be text between 1 and 2000 characters.")
                continue
            async with connection.busy:
                # Checked before every write too, so a signed-out session cannot post until the next heartbeat.
                if not await still_valid():
                    return 4401, "session ended"
                try:
                    await on_message(body)
                except AppError as exc:
                    refuse(exc.code, exc.message)


hub = Hub()
