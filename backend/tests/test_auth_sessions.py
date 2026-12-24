"""Cookie sessions: refresh rotation, logout, revocation, CSRF, WebSocket authentication."""
import asyncio
import time
from types import SimpleNamespace

import pytest
from sqlalchemy import select
from starlette.datastructures import Headers, State

from app.core import csrf, oidc, sessions
from app.core.errors import Forbidden, Unauthorized
from app.deps import authenticate_websocket, websocket_session_valid
from app.models import AuditLog
from tests.conftest import access_claims, sign


@pytest.fixture
async def user(make_user):
    return await make_user("client")


def expired_token(user):
    return sign(access_claims(user.id, "client", iat=int(time.time()) - 600, exp=int(time.time()) - 300))


async def test_session_works(session_client_for, user):
    assert (await (await session_client_for(user)).get("/api/v1/me")).json()["id"] == str(user.id)


async def test_unknown_session_is_401_and_clears_cookies(new_client):
    response = await new_client(cookies={sessions.COOKIE: "made-up"}).get("/api/v1/me")
    assert response.status_code == 401
    assert sum("Max-Age=0" in c for c in response.headers.get_list("set-cookie")) == 2


async def test_stale_cookie_does_not_break_public_pages(new_client):
    assert (await new_client(cookies={sessions.COOKIE: "made-up"}).get("/api/v1/skills")).status_code == 200


async def test_refresh_rotates_both_tokens(session_client_for, user, keycloak, redis):
    client = await session_client_for(user, access_token=expired_token(user), expires_in=-300)
    before = await sessions.load(redis, client.cookies[sessions.COOKIE])
    assert (await client.get("/api/v1/me")).status_code == 200
    after = await sessions.load(redis, client.cookies[sessions.COOKIE])
    assert after.access != before.access and after.refresh != before.refresh
    assert before.refresh not in keycloak.refresh_tokens


async def test_parallel_requests_spend_the_refresh_token_once(session_client_for, user, keycloak, monkeypatch):
    real = oidc.refresh

    async def slow(token):
        await asyncio.sleep(0.3)  # long enough for every other request to be waiting
        return await real(token)

    monkeypatch.setattr(oidc, "refresh", slow)
    client = await session_client_for(user, access_token=expired_token(user), expires_in=-300)
    responses = await asyncio.gather(*(client.get("/api/v1/me") for _ in range(8)))
    assert [r.status_code for r in responses] == [200] * 8
    assert len(keycloak.calls("POST", "/token")) == 1


async def test_rejected_refresh_ends_the_session(session_client_for, user, keycloak, redis, db):
    client = await session_client_for(user, access_token=expired_token(user), expires_in=-300)
    keycloak.refresh_tokens.clear()  # reused, expired or revoked at Keycloak
    assert (await client.get("/api/v1/me")).status_code == 401
    assert not await redis.keys("session:*")
    entry = await db.scalar(select(AuditLog).where(AuditLog.action == "auth.token_rejected"))
    assert entry.detail["reason"] == "refresh_rejected"


async def test_keycloak_outage_does_not_end_sessions(session_client_for, user, keycloak, redis):
    client = await session_client_for(user, access_token=expired_token(user), expires_in=-300)
    await client.get("/api/v1/skills")
    keycloak.down = True
    await redis.hset((await redis.keys("session:*"))[0], "access_expires", "0")
    assert (await client.get("/api/v1/me")).status_code == 503
    keycloak.down = False
    assert (await client.get("/api/v1/me")).status_code == 200


async def test_near_expiry_uses_the_old_token_while_keycloak_is_down(session_client_for, user, keycloak):
    client = await session_client_for(user, expires_in=10)
    await client.get("/api/v1/me")  # loads the signing keys, and refreshes
    client = await session_client_for(user, expires_in=10)
    keycloak.down = True
    assert (await client.get("/api/v1/me")).status_code == 200


async def test_session_revoked_during_refresh_is_not_resurrected(session_client_for, user, keycloak, redis, monkeypatch):
    client = await session_client_for(user, access_token=expired_token(user), expires_in=-300)
    real = oidc.refresh

    async def slow(token):
        tokens = await real(token)
        await redis.delete(*await redis.keys("session:*"))  # logout elsewhere, in the middle of our refresh
        return tokens

    monkeypatch.setattr(oidc, "refresh", slow)
    assert (await client.get("/api/v1/me")).status_code == 401
    assert not await redis.keys("session:*")
    assert len(keycloak.ended) == 1  # the freshly issued tokens are killed too


async def test_logout(session_client_for, new_client, user, keycloak, redis):
    client = await session_client_for(user)
    session = await sessions.load(redis, client.cookies[sessions.COOKIE])
    stolen = dict(client.cookies)
    response = await client.post("/api/v1/auth/logout")
    assert response.status_code == 204
    assert sum("Max-Age=0" in c for c in response.headers.get_list("set-cookie")) == 2
    assert keycloak.ended == [session.refresh]
    assert (await new_client(cookies=stolen).get("/api/v1/me")).status_code == 401
    bearer = {"Authorization": f"Bearer {session.access}"}
    assert (await new_client(headers=bearer).get("/api/v1/me")).status_code == 401
    assert (await client.post("/api/v1/auth/logout")).status_code == 204  # idempotent


async def test_logout_works_while_keycloak_is_down(session_client_for, user, keycloak, redis):
    client = await session_client_for(user)
    await client.get("/api/v1/me")
    keycloak.down = True
    assert (await client.post("/api/v1/auth/logout")).status_code == 204
    assert not await redis.keys("session:*")


async def test_list_and_revoke_sessions(session_client_for, user):
    a, b, c = [await session_client_for(user) for _ in range(3)]
    listed = (await a.get("/api/v1/auth/sessions")).json()
    assert len(listed) == 3
    assert set(listed[0]) == {"id", "created_at", "last_seen_at", "ip", "user_agent", "current"}
    assert sum(s["current"] for s in listed) == 1
    b_id = next(s["id"] for s in (await b.get("/api/v1/auth/sessions")).json() if s["current"])
    assert (await a.delete(f"/api/v1/auth/sessions/{b_id}")).status_code == 204
    assert (await b.get("/api/v1/me")).status_code == 401
    assert (await a.delete("/api/v1/auth/sessions")).status_code == 204
    assert (await c.get("/api/v1/me")).status_code == 401
    assert (await a.get("/api/v1/me")).status_code == 200


async def test_cannot_revoke_another_users_session(session_client_for, user, make_user):
    victim = await session_client_for(user)
    session_id = (await victim.get("/api/v1/auth/sessions")).json()[0]["id"]
    attacker = await session_client_for(await make_user("client"))
    assert (await attacker.delete(f"/api/v1/auth/sessions/{session_id}")).status_code == 404
    assert (await victim.get("/api/v1/me")).status_code == 200


# CSRF

PATCH = {"json": {"display_name": "Changed"}}


async def test_csrf_accepts_the_real_page(session_client_for, user):
    assert (await (await session_client_for(user)).patch("/api/v1/me", **PATCH)).status_code == 200


@pytest.mark.parametrize("headers", [
    {csrf.HEADER: ""}, {csrf.HEADER: "wrong"}, {"Origin": "https://evil.example"}, {"Origin": "null"},
])
async def test_csrf_rejects(session_client_for, user, db, headers):
    client = await session_client_for(user)
    response = await client.patch("/api/v1/me", headers=headers, **PATCH)
    assert (response.status_code, response.json()["error"]["code"]) == (403, "csrf_failed")
    await db.refresh(user)
    assert user.display_name != "Changed"
    entry = await db.scalar(select(AuditLog).where(AuditLog.action == "security.csrf_failed"))
    assert entry.detail["path"] == "/api/v1/me"  # recorded although the request failed


async def test_csrf_token_of_another_session_is_refused(session_client_for, user, make_user):
    """Planting a matching cookie and header is not enough: the value must belong to this session."""
    client, other = await session_client_for(user), await session_client_for(await make_user("client"))
    foreign = other.cookies[csrf.COOKIE]
    client.cookies.clear()
    cookies = {sessions.COOKIE: (await session_client_for(user)).cookies[sessions.COOKIE], csrf.COOKIE: foreign}
    client.cookies.update(cookies)
    assert (await client.patch("/api/v1/me", headers={csrf.HEADER: foreign}, **PATCH)).status_code == 403


async def test_logout_needs_csrf(session_client_for, user):
    client = await session_client_for(user)
    assert (await client.post("/api/v1/auth/logout", headers={csrf.HEADER: "x"})).status_code == 403
    assert (await client.get("/api/v1/me")).status_code == 200


# WebSocket handshake


def fake_ws(cookies=None, origin="https://localhost"):
    headers = Headers({"origin": origin} if origin else {})
    return SimpleNamespace(
        headers=headers, cookies=dict(cookies or {}), scope={"type": "websocket"}, state=State(),
        client=SimpleNamespace(host="127.0.0.1"))


async def test_websocket_authentication(session_client_for, user, db, redis):
    client = await session_client_for(user)
    ws = fake_ws(client.cookies)
    assert (await authenticate_websocket(ws, db, redis)).id == user.id
    assert await websocket_session_valid(ws, redis)
    await client.post("/api/v1/auth/logout")
    assert not await websocket_session_valid(ws, redis)
    with pytest.raises(Unauthorized):
        await authenticate_websocket(ws, db, redis)


@pytest.mark.parametrize("origin", [None, "https://evil.example", "null"])
async def test_websocket_requires_an_allowed_origin(session_client_for, user, db, redis, origin):
    client = await session_client_for(user)
    with pytest.raises(Forbidden):
        await authenticate_websocket(fake_ws(client.cookies, origin), db, redis)
