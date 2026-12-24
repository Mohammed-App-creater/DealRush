"""Request dependencies: who is calling, and whether they may."""
from dataclasses import dataclass
from typing import Annotated, Any
from uuid import UUID

from fastapi import Depends, WebSocket
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.requests import HTTPConnection

from app.core import csrf, oidc, ratelimit, sessions
from app.core.config import get_settings
from app.core.db import get_db
from app.core.errors import AppError, Forbidden, InvalidToken, Unauthorized, Unavailable
from app.core.redis import get_redis
from app.models import Role, User, UserStatus

DB = Annotated[AsyncSession, Depends(get_db)]
RedisDep = Annotated[Redis, Depends(get_redis)]


@dataclass
class Principal:
    user: User
    claims: dict[str, Any]
    session: sessions.Session | None  # None for Bearer tokens


def client_ip(request: HTTPConnection) -> str:
    """Uvicorn already replaced this with the address Nginx forwarded."""
    return request.client.host if request.client else "unknown"


async def _authenticate(conn: HTTPConnection, db: AsyncSession, redis: Redis) -> Principal | None:
    header = conn.headers.get("authorization")
    session_id = conn.cookies.get(sessions.COOKIE)
    session = None
    if header is not None:
        scheme, _, token = header.partition(" ")
        if scheme.lower() != "bearer" or not token:
            raise InvalidToken("scheme")
    elif session_id:
        session = await sessions.load(redis, session_id)
        if session is None:
            return None
        if conn.scope["type"] == "http" and conn.scope["method"] not in csrf.SAFE_METHODS:
            csrf.check(conn, session_id)
        session = await sessions.fresh(redis, session)
        token = session.access
    else:
        return None

    claims = await oidc.validate_access_token(token, redis)
    if session is not None and claims["sub"] != str(session.user_id):
        raise InvalidToken("subject")
    conn.state.user_id = UUID(claims["sub"])
    user = await db.get(User, UUID(claims["sub"]))
    if user is None:
        conn.state.user_id = None  # no row to reference in the audit log
        raise InvalidToken("unknown_user")
    if user.status is UserStatus.suspended:
        raise Forbidden("This account is suspended.", "account_suspended")
    if session is not None:
        await sessions.touch(redis, session, client_ip(conn))
    return Principal(user, claims, session)


async def get_principal(conn: HTTPConnection, db: DB, redis: RedisDep) -> Principal | None:
    """Runs on every /api/v1 HTTP route (see main.py), so CSRF and rate limits cannot be forgotten on one."""
    if conn.scope["type"] == "websocket":
        return None  # authenticate_websocket() does this, with its own rules
    try:
        principal = await _authenticate(conn, db, redis)
    except Unavailable:
        raise
    except AppError:
        await ratelimit.hit(redis, "api", f"ip:{client_ip(conn)}")  # guessing credentials is limited too
        raise
    await ratelimit.hit(redis, "api", f"user:{principal.user.id}" if principal else f"ip:{client_ip(conn)}")
    return principal


PrincipalDep = Annotated[Principal | None, Depends(get_principal)]


async def _check_role(principal: Principal, redis: Redis) -> User:
    """The token and the database must agree on the role."""
    user, roles = principal.user, oidc.token_roles(principal.claims)
    expected = {user.role} if user.role else set()
    if roles != expected and not roles and principal.session is not None:
        # Onboarding finished in another session: this one still holds a token from before the role existed.
        principal.session = await sessions.fresh(redis, principal.session, force=True)
        principal.claims = await oidc.validate_access_token(principal.session.access, redis)
        roles = oidc.token_roles(principal.claims)
    if roles != expected:
        raise Forbidden("Your account role could not be confirmed. Please sign in again.", "role_mismatch")
    return user


async def _optional_user(principal: PrincipalDep, redis: RedisDep) -> User | None:
    return await _check_role(principal, redis) if principal else None


OptionalUser = Annotated[User | None, Depends(_optional_user)]


async def _authed_user(user: OptionalUser) -> User:
    if user is None:
        raise Unauthorized("Please sign in to continue.")
    return user


AuthedUser = Annotated[User, Depends(_authed_user)]


async def _current_user(user: AuthedUser) -> User:
    if user.role is None:
        raise Forbidden("Finish setting up your account first.", "onboarding_required")
    return user


CurrentUser = Annotated[User, Depends(_current_user)]


def _require(role: Role):
    async def check(user: CurrentUser) -> User:
        if user.role is not role:
            raise Forbidden("You do not have permission to do this.")
        return user

    return check


ClientUser = Annotated[User, Depends(_require(Role.client))]
FreelancerUser = Annotated[User, Depends(_require(Role.freelancer))]
AdminUser = Annotated[User, Depends(_require(Role.admin))]


async def authenticate_websocket(ws: WebSocket, db: AsyncSession, redis: Redis) -> User:
    """Browsers send cookies on cross-site WebSocket handshakes and CORS does not apply, so Origin is mandatory."""
    if ws.headers.get("origin") not in get_settings().allowed_origins:
        raise Forbidden("This origin is not allowed.", "origin_not_allowed")
    if ws.headers.get("authorization") is not None:
        raise Unauthorized("Use a browser session for live updates.")
    try:
        principal = await _authenticate(ws, db, redis)
    except AppError:
        await ratelimit.hit(redis, "api", f"ip:{client_ip(ws)}")
        raise
    await ratelimit.hit(redis, "api", f"user:{principal.user.id}" if principal else f"ip:{client_ip(ws)}")
    if principal is None:
        raise Unauthorized("Please sign in to continue.")
    user = await _check_role(principal, redis)
    if user.role is None:
        raise Forbidden("Finish setting up your account first.", "onboarding_required")
    return user


async def websocket_session_valid(ws: WebSocket, redis: Redis) -> bool:
    """Suspension, logout and remote revocation all delete the session; refreshing notices a Keycloak-side logout."""
    session = await sessions.load(redis, ws.cookies.get(sessions.COOKIE, ""))
    if session is None:
        return False
    try:
        session = await sessions.fresh(redis, session)
        await oidc.validate_access_token(session.access, redis)
    except AppError:
        return False
    return True
