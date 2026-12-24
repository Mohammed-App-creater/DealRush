import asyncio
import json
from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import UUID

from redis.asyncio import Redis
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import cache, oidc, ratelimit, sessions
from app.core.config import get_settings
from app.core.errors import InvalidToken, NotFound, RateLimited
from app.core.security import digest, random_token, safe_next
from app.models import Severity, User, UserStatus
from app.repositories import users as repo
from app.schemas.users import SessionOut
from app.services import audit
from app.services.users import add_profile

LOGIN_TTL = 600


class LoginFailed(Exception):
    """`code` is shown to the user by the frontend, `reason` is for the audit log."""

    def __init__(self, code: str, reason: str | None = None):
        super().__init__(code)
        self.code, self.reason = code, reason or code


@dataclass
class SignedIn:
    session_id: str
    next: str


async def start_login(redis: Redis, ip: str, next_path: str | None, register: bool, binding: str | None) -> tuple[str, str]:
    """Return the Keycloak URL and the value tying this attempt to the browser."""
    await ratelimit.hit(redis, "auth_start", ip)
    # Reused when present, so signing in from two tabs at once works.
    binding = binding if binding and len(binding) == 43 else random_token()
    state, nonce, verifier = random_token(), random_token(), random_token()
    attempt = {"nonce": nonce, "verifier": verifier, "next": safe_next(next_path), "binding": digest(binding)}
    await redis.set(f"login:{digest(state)}", json.dumps(attempt), ex=LOGIN_TTL)
    return oidc.authorization_url(state=state, nonce=nonce, verifier=verifier, register=register), binding


async def finish_login(
    db: AsyncSession, redis: Redis, *, code: str | None, state: str | None, error: str | None, issuer: str | None,
    binding: str | None, old_session: str | None, ip: str, user_agent: str,
) -> SignedIn:
    try:
        return await _finish(db, redis, code, state, error, issuer, binding, old_session, ip, user_agent)
    except LoginFailed as exc:
        await db.rollback()
        await audit.record_now("auth.login_failed", ip=ip, severity=Severity.warning, reason=exc.reason)
        raise
    except oidc.KeycloakUnavailable as exc:
        raise LoginFailed("auth_unavailable") from exc


async def _finish(
    db: AsyncSession, redis: Redis, code: str | None, state: str | None, error: str | None, issuer: str | None,
    binding: str | None, old_session: str | None, ip: str, user_agent: str,
) -> SignedIn:
    raw = await redis.getdel(f"login:{digest(state)}") if state else None  # single use
    if raw is None:
        raise LoginFailed("login_expired", "unknown_state")
    attempt = json.loads(raw)
    if not binding or digest(binding) != attempt["binding"]:
        raise LoginFailed("login_expired", "state_not_bound_to_browser")
    if issuer is not None and issuer != get_settings().issuer:  # RFC 9207
        raise LoginFailed("login_failed", "issuer")
    if error or not code:
        raise LoginFailed("login_cancelled" if error == "access_denied" else "login_failed", "provider_error")
    try:
        tokens = await oidc.exchange_code(code, attempt["verifier"])
    except oidc.GrantRejected as exc:
        raise LoginFailed("login_failed", "code_rejected") from exc
    try:
        try:
            identity = await oidc.validate_id_token(tokens["id_token"], attempt["nonce"])
            access = await oidc.validate_access_token(tokens["access_token"], redis)
        except InvalidToken as exc:
            raise LoginFailed("login_failed", f"token_{exc.reason}") from exc
        if access["sub"] != identity["sub"]:
            raise LoginFailed("login_failed", "subject")
        user = await _upsert(db, identity, access, ip)
        await db.commit()
    except LoginFailed:
        await sessions.end_at_keycloak(tokens["refresh_token"])  # or the next attempt would sign in silently
        raise
    await cache.invalidate(redis, "freelancer", "stats")
    if old_session and (previous := await sessions.load(redis, old_session)):
        await sessions.revoke(redis, previous)
    session_id = await sessions.create(redis, user.id, tokens, ip, user_agent)
    return SignedIn(session_id, attempt["next"] if user.role else "/onboarding")


def _display_name(claims: dict) -> str:
    raw = str(claims.get("name") or claims.get("preferred_username") or claims["email"].split("@")[0])
    return "".join(c for c in raw if ord(c) >= 32).strip()[:80] or "New member"


async def _upsert(db: AsyncSession, identity: dict, access: dict, ip: str) -> User:
    user_id = UUID(identity["sub"])
    email = str(identity.get("email") or "").lower()
    if not email:
        raise LoginFailed("login_failed", "no_email")
    identity["email"] = email
    try:
        created = await repo.insert_if_new(db, user_id, email, _display_name(identity))
        user = await repo.lock(db, user_id)
        assert user is not None
        user.email = email
        await db.flush()
    except IntegrityError as exc:
        # The address belongs to another account id. Linking them here would be an account takeover.
        raise LoginFailed("account_conflict") from exc
    if user.status is UserStatus.suspended:
        raise LoginFailed("account_suspended")

    roles = oidc.token_roles(access)
    if user.role is None and len(roles) == 1:
        # Assigned in Keycloak: an administrator, or an onboarding that failed after its Keycloak step.
        user.role = next(iter(roles))
        await add_profile(db, user)
        await audit.record(db, "user.role_assigned", actor_id=user.id, resource_type="user", resource_id=user.id, ip=ip,
                           role=user.role.value, source="keycloak")
    if roles != ({user.role} if user.role else set()):
        raise LoginFailed("role_mismatch")
    user.last_login_at = datetime.now(UTC)
    if created:
        await audit.record(db, "auth.registered", actor_id=user.id, resource_type="user", resource_id=user.id, ip=ip)
    await audit.record(db, "auth.login", actor_id=user.id, resource_type="user", resource_id=user.id, ip=ip)
    return user


async def logout(db: AsyncSession, redis: Redis, user: User, session: sessions.Session | None, claims: dict, ip: str) -> None:
    if session:
        await sessions.revoke(redis, session)
    else:
        await oidc.revoke_claims(redis, claims)
    await audit.record(db, "auth.logout", actor_id=user.id, resource_type="user", resource_id=user.id, ip=ip)
    await db.commit()


async def list_sessions(redis: Redis, user: User, current: sessions.Session | None) -> list[SessionOut]:
    return [
        SessionOut(id=s.id, created_at=s.created_at, last_seen_at=s.last_seen_at, ip=s.ip, user_agent=s.user_agent,
                   current=current is not None and s.key == current.key)
        for s in await sessions.list_for(redis, user.id)
    ]


async def revoke_session(db: AsyncSession, redis: Redis, user: User, session_id: UUID, ip: str) -> None:
    session = next((s for s in await sessions.list_for(redis, user.id) if s.id == str(session_id)), None)
    if session is None:
        raise NotFound("Session not found.")
    await sessions.revoke(redis, session)
    await audit.record(db, "auth.session_revoked", actor_id=user.id, resource_type="session", resource_id=session_id, ip=ip)
    await db.commit()


async def revoke_other_sessions(
    db: AsyncSession, redis: Redis, user: User, current: sessions.Session | None, ip: str
) -> None:
    others = [s for s in await sessions.list_for(redis, user.id) if current is None or s.key != current.key]
    await asyncio.gather(*(sessions.revoke(redis, s) for s in others))
    await audit.record(db, "auth.other_sessions_revoked", actor_id=user.id, resource_type="user", resource_id=user.id, ip=ip,
                       count=len(others))
    await db.commit()


async def count_login_attempt(redis: Redis, ip: str) -> str | None:
    """One credential post to Keycloak, reported by Nginx. Returns the seconds to wait when over the limit."""
    try:
        await ratelimit.hit(redis, "login", ip)
    except RateLimited as exc:
        if exc.first_block:
            await audit.record_now("security.login_throttled", ip=ip, severity=Severity.warning)
        return (exc.headers or {})["Retry-After"]
    return None


