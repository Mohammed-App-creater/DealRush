from typing import Annotated, Literal
from urllib.parse import urlencode
from uuid import UUID

from fastapi import Query, Request
from fastapi.responses import RedirectResponse, Response

from app.core import sessions
from app.core.middleware import error_response
from app.deps import DB, AuthedUser, PrincipalDep, RedisDep, client_ip
from app.services import auth

BINDING_COOKIE = "__Host-dr_login"


async def login(
    request: Request, redis: RedisDep, next: str | None = None, mode: Literal["login", "register"] = "login"
) -> RedirectResponse:
    """Redirects to Keycloak to sign in or register."""
    url, binding = await auth.start_login(
        redis, client_ip(request), next, mode == "register", request.cookies.get(BINDING_COOKIE))
    response = RedirectResponse(url, 302)
    response.set_cookie(BINDING_COOKIE, binding, max_age=auth.LOGIN_TTL, path="/", secure=True, httponly=True, samesite="lax")
    return response


async def callback(
    request: Request, db: DB, redis: RedisDep,
    code: Annotated[str | None, Query(max_length=2000)] = None,
    state: Annotated[str | None, Query(max_length=200)] = None,
    error: Annotated[str | None, Query(max_length=200)] = None,
    iss: Annotated[str | None, Query(max_length=500)] = None,
) -> RedirectResponse:
    """Where Keycloak returns the browser. Failures land on `/?auth_error=<code>`."""
    try:
        result = await auth.finish_login(
            db, redis, code=code, state=state, error=error, issuer=iss, binding=request.cookies.get(BINDING_COOKIE),
            old_session=request.cookies.get(sessions.COOKIE), ip=client_ip(request),
            user_agent=request.headers.get("user-agent", ""),
        )
    except auth.LoginFailed as exc:
        return RedirectResponse("/?" + urlencode({"auth_error": exc.code}), 302)
    response = RedirectResponse(result.next, 302)
    sessions.set_cookies(response, result.session_id)
    response.delete_cookie(BINDING_COOKIE, path="/", secure=True, httponly=True, samesite="lax")
    return response


async def logout(request: Request, db: DB, redis: RedisDep, principal: PrincipalDep) -> Response:
    """Also succeeds when the session is already gone."""
    if principal:
        await auth.logout(db, redis, principal.user, principal.session, principal.claims, client_ip(request))
    response = Response(status_code=204)
    sessions.clear_cookies(response)
    return response


async def list_sessions(redis: RedisDep, user: AuthedUser, principal: PrincipalDep):
    return await auth.list_sessions(redis, user, principal.session)


async def revoke_session(session_id: UUID, request: Request, db: DB, redis: RedisDep, user: AuthedUser) -> None:
    await auth.revoke_session(db, redis, user, session_id, client_ip(request))


async def revoke_other_sessions(request: Request, db: DB, redis: RedisDep, user: AuthedUser, principal: PrincipalDep) -> None:
    await auth.revoke_other_sessions(db, redis, user, principal.session, client_ip(request))


async def login_throttle(request: Request, redis: RedisDep) -> Response:
    """Asked by Nginx (auth_request) before it forwards credentials to Keycloak."""
    retry_after = await auth.count_login_attempt(redis, client_ip(request))
    if retry_after is None:
        return Response(status_code=204)
    return error_response(403, "rate_limited", "Too many sign-in attempts.", {"Retry-After": retry_after})
