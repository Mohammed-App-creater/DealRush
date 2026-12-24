"""Browser sessions in Redis. The cookie holds a random id; Redis holds the tokens, encrypted, under a hash of it."""
import logging
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import UUID, uuid4

from redis.asyncio import Redis
from redis.exceptions import LockError
from starlette.responses import Response

from app.core import csrf, oidc
from app.core.config import get_settings
from app.core.errors import InvalidToken, Unauthorized
from app.core.security import csrf_token, decrypt, digest, encrypt, random_token

log = logging.getLogger("dealrush.sessions")

COOKIE = "__Host-dr_session"
REFRESH_MARGIN = 30  # seconds before expiry
TOUCH_INTERVAL = 60

# Never recreate a session that was revoked while a refresh was in flight.
_UPDATE = """
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
redis.call('HSET', KEYS[1], unpack(ARGV))
return 1
"""


@dataclass
class Session:
    key: str  # hash of the cookie value
    id: str  # public id, for the session list
    user_id: UUID
    created_at: datetime
    last_seen_at: datetime
    ip: str
    user_agent: str
    access: str
    refresh: str
    access_expires: float


def _name(key: str) -> str:
    return f"session:{key}"


def _index(user_id: UUID) -> str:
    return f"user_sessions:{user_id}"


def _token_fields(tokens: dict) -> dict[str, str]:
    return {
        "access": encrypt(tokens["access_token"]), "refresh": encrypt(tokens["refresh_token"]),
        "access_expires": str(time.time() + tokens["expires_in"]),
    }


async def create(redis: Redis, user_id: UUID, tokens: dict, ip: str, user_agent: str) -> str:
    """Store the session and return the cookie value, which is kept nowhere else."""
    session_id, ttl, now = random_token(), get_settings().session_ttl_seconds, datetime.now(UTC).isoformat()
    key = digest(session_id)
    async with redis.pipeline(transaction=True) as pipe:
        pipe.hset(_name(key), mapping={
            "id": str(uuid4()), "user_id": str(user_id), "created_at": now, "last_seen_at": now,
            "ip": ip, "user_agent": user_agent[:300], **_token_fields(tokens),
        })
        pipe.expire(_name(key), ttl)
        pipe.sadd(_index(user_id), key)
        pipe.expire(_index(user_id), ttl)
        await pipe.execute()
    return session_id


def _parse(key: str, data: dict[str, str]) -> Session:
    return Session(
        key=key, id=data["id"], user_id=UUID(data["user_id"]), created_at=datetime.fromisoformat(data["created_at"]),
        last_seen_at=datetime.fromisoformat(data["last_seen_at"]), ip=data["ip"], user_agent=data["user_agent"],
        access=decrypt(data["access"]), refresh=decrypt(data["refresh"]), access_expires=float(data["access_expires"]),
    )


async def _load(redis: Redis, key: str) -> Session | None:
    data = await redis.hgetall(_name(key))
    return _parse(key, data) if data else None


async def load(redis: Redis, session_id: str) -> Session | None:
    return await _load(redis, digest(session_id))


async def _update(redis: Redis, key: str, fields: dict[str, str]) -> bool:
    return bool(await redis.eval(_UPDATE, 1, _name(key), *[part for pair in fields.items() for part in pair]))


async def touch(redis: Redis, session: Session, ip: str) -> None:
    now = datetime.now(UTC)
    if (now - session.last_seen_at).total_seconds() >= TOUCH_INTERVAL:
        await _update(redis, session.key, {"last_seen_at": now.isoformat(), "ip": ip})


async def fresh(redis: Redis, session: Session, *, force: bool = False) -> Session:
    """Return the session with a usable access token, refreshing it when near expiry or when forced."""
    if not force and session.access_expires - time.time() > REFRESH_MARGIN:
        return session
    # Keycloak refuses a refresh token used twice, so exactly one request may spend it.
    # The lock outlives the 10 s bound on the Keycloak call.
    lock = redis.lock(f"lock:refresh:{session.key}", timeout=20, blocking_timeout=12)
    if not await lock.acquire():
        raise oidc.KeycloakUnavailable
    try:
        current = await _load(redis, session.key)
        if current is None:
            raise Unauthorized("Your session has ended. Please sign in again.")
        if current.access != session.access:  # another request refreshed it while this one waited
            return current
        try:
            tokens = await oidc.refresh(current.refresh)
        except oidc.KeycloakUnavailable:
            if not force and current.access_expires > time.time():
                return current
            raise
        except oidc.GrantRejected as exc:
            await _delete(redis, current)
            raise InvalidToken("refresh_rejected") from exc
        if not await _update(redis, current.key, _token_fields(tokens)):
            await end_at_keycloak(tokens["refresh_token"])  # revoked meanwhile: do not leave live tokens behind
            raise Unauthorized("Your session has ended. Please sign in again.")
        renewed = await _load(redis, current.key)
        if renewed is None:
            raise Unauthorized("Your session has ended. Please sign in again.")
        return renewed
    finally:
        try:
            await lock.release()
        except LockError:
            log.warning("refresh_lock_expired")


async def _delete(redis: Redis, session: Session) -> None:
    async with redis.pipeline(transaction=True) as pipe:
        pipe.delete(_name(session.key))
        pipe.srem(_index(session.user_id), session.key)
        await pipe.execute()


async def end_at_keycloak(refresh_token: str) -> None:
    try:
        await oidc.end_session(refresh_token)
    except oidc.KeycloakUnavailable:
        # The local session and its access token are already dead; the refresh token never left the server.
        log.warning("keycloak_logout_failed")


async def revoke(redis: Redis, session: Session) -> None:
    await _delete(redis, session)
    try:
        await oidc.revoke_claims(redis, await oidc.validate_access_token(session.access, redis))
    except (InvalidToken, oidc.KeycloakUnavailable):
        pass  # expired or already revoked
    await end_at_keycloak(session.refresh)


async def list_for(redis: Redis, user_id: UUID) -> list[Session]:
    found = []
    for key in await redis.smembers(_index(user_id)):
        if session := await _load(redis, key):
            found.append(session)
        else:
            await redis.srem(_index(user_id), key)
    return sorted(found, key=lambda s: s.last_seen_at, reverse=True)


async def drop_all(redis: Redis, user_id: UUID) -> int:
    """End every session locally at once. The caller logs the user out at Keycloak."""
    await oidc.revoke_user(redis, user_id)
    sessions = await list_for(redis, user_id)
    for session in sessions:
        await _delete(redis, session)
    return len(sessions)


def set_cookies(response: Response, session_id: str) -> None:
    ttl = get_settings().session_ttl_seconds
    response.set_cookie(COOKIE, session_id, max_age=ttl, path="/", secure=True, httponly=True, samesite="lax")
    response.set_cookie(csrf.COOKIE, csrf_token(session_id), max_age=ttl, path="/", secure=True, httponly=False, samesite="lax")


def clear_cookies(response: Response) -> None:
    response.delete_cookie(COOKIE, path="/", secure=True, httponly=True, samesite="lax")
    response.delete_cookie(csrf.COOKIE, path="/", secure=True, samesite="lax")
