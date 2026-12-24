import asyncio
import contextlib
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from importlib.resources import files

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response
from redis.exceptions import RedisError
from sqlalchemy import text
from starlette.exceptions import HTTPException
from starlette.middleware.cors import CORSMiddleware

from app.core import csrf, oidc, sessions
from app.core.config import get_settings
from app.core.db import engine
from app.core.errors import AppError, Forbidden, InvalidToken, RateLimited
from app.core.middleware import InputLimits, RequestLog, SecurityHeaders, configure_logging, error_response
from app.core.redis import redis_client
from app.deps import DB, RedisDep, client_ip, get_principal
from app.models import Severity
from app.routes import admin, auth, contracts, dashboards, negotiations, notifications, projects, proposals, users
from app.services import audit, realtime, scheduler


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    configure_logging()
    stop = asyncio.Event()
    await realtime.hub.start()
    sweeper = asyncio.create_task(scheduler.run(stop))
    try:
        yield
    finally:
        stop.set()
        with contextlib.suppress(asyncio.CancelledError, TimeoutError):
            await asyncio.wait_for(sweeper, 5)
        await realtime.hub.stop()
        await oidc.http.aclose()
        await redis_client.aclose()
        await engine.dispose()


app = FastAPI(
    title="DealRush API", version="1.0.0", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url="/api/openapi.json",
    description="Browsers use the session cookie plus `X-CSRF-Token`; API clients send `Authorization: Bearer <access token>`.",
)
# Last added runs first: headers wrap everything, including CORS answers and unexpected errors.
app.add_middleware(InputLimits)
app.add_middleware(RequestLog)
app.add_middleware(
    CORSMiddleware, allow_origins=get_settings().allowed_origins, allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"], allow_headers=["Content-Type", csrf.HEADER],
    expose_headers=["Retry-After", "X-Request-ID"], max_age=600,
)
app.add_middleware(SecurityHeaders)

for module in (auth, users, admin, projects, proposals, negotiations, contracts, notifications, dashboards):
    app.include_router(module.router, prefix="/api/v1", dependencies=[Depends(get_principal)])
app.include_router(auth.internal, prefix="/api/internal", include_in_schema=False)


# Errors


async def _audit_denial(request: Request, exc: AppError) -> None:
    detail = {"method": request.method, "path": request.url.path[:200]}
    if isinstance(exc, InvalidToken):
        action, detail["reason"] = "auth.token_rejected", exc.reason
    elif isinstance(exc, RateLimited):
        if not exc.first_block:
            return
        action, detail["limit"] = "security.rate_limited", exc.limit_name
    elif isinstance(exc, Forbidden) and exc.code != "onboarding_required":
        action = "security.csrf_failed" if exc.code == "csrf_failed" else "security.access_denied"
        detail["code"] = exc.code
    else:
        return
    await audit.record_now(
        action, actor_id=getattr(request.state, "user_id", None), ip=client_ip(request), severity=Severity.warning, **detail,
    )


@app.exception_handler(AppError)
async def app_error(request: Request, exc: AppError) -> JSONResponse:
    await _audit_denial(request, exc)
    response = error_response(exc.status, exc.code, exc.message, exc.headers)
    if exc.status == 401 and sessions.COOKIE in request.cookies and "authorization" not in request.headers:
        sessions.clear_cookies(response)
    return response


@app.exception_handler(RequestValidationError)
async def invalid_input(_: Request, exc: RequestValidationError) -> JSONResponse:
    fields: dict[str, str] = {}
    for error in exc.errors():
        name = ".".join(str(part) for part in error["loc"][1:]) if error["type"] != "json_invalid" else ""
        fields.setdefault(name or "body", error["msg"].removeprefix("Value error, "))
    return error_response(422, "validation_error", "Please check the highlighted fields.", fields=fields)


@app.exception_handler(HTTPException)
async def http_error(_: Request, exc: HTTPException) -> JSONResponse:
    code = {404: "not_found", 405: "method_not_allowed", 413: "payload_too_large"}.get(exc.status_code, "http_error")
    return error_response(exc.status_code, code, str(exc.detail), dict(exc.headers or {}))


@app.exception_handler(RedisError)
async def redis_down(_: Request, __: RedisError) -> JSONResponse:
    """Sessions, revocation and rate limits live in Redis: without it requests are refused, not waved through."""
    return error_response(503, "service_unavailable", "The service is temporarily unavailable.", {"Retry-After": "5"})


# Health and documentation


@app.get("/api/health", tags=["health"])
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/health/ready", tags=["health"])
async def ready(db: DB, redis: RedisDep) -> JSONResponse:
    checks = {}
    for name, probe in (("database", lambda: db.execute(text("SELECT 1"))), ("redis", redis.ping)):
        try:
            async with asyncio.timeout(3):
                await probe()
            checks[name] = "ok"
        except Exception:  # any failure means not ready
            checks[name] = "unavailable"
    ok = all(v == "ok" for v in checks.values())
    return JSONResponse({"status": "ok" if ok else "unavailable", **checks}, 200 if ok else 503)


_SWAGGER = files("fastapi_swagger") / "resources"
_DOCS_HTML = """<!doctype html><html lang="en"><head><meta charset="utf-8"><title>DealRush API</title>
<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,">
<link rel="stylesheet" href="/api/docs/swagger-ui.css"></head><body><div id="swagger-ui"></div>
<script src="/api/docs/swagger-ui-bundle.js"></script><script src="/api/docs/init.js"></script></body></html>"""
_DOCS_INIT = """SwaggerUIBundle({
  url: "/api/openapi.json", dom_id: "#swagger-ui", deepLinking: true, validatorUrl: null,
  requestInterceptor: (request) => {
    const csrf = document.cookie.match(/(?:^|; )CSRF_COOKIE=([^;]+)/);
    if (csrf) request.headers["CSRF_HEADER"] = csrf[1];
    return request;
  },
});""".replace("CSRF_COOKIE", csrf.COOKIE).replace("CSRF_HEADER", csrf.HEADER)


@app.get("/api/docs", include_in_schema=False)
async def docs() -> HTMLResponse:
    return HTMLResponse(_DOCS_HTML)


@app.get("/api/docs/init.js", include_in_schema=False)
async def docs_init() -> Response:
    return Response(_DOCS_INIT, media_type="text/javascript")


@app.get("/api/docs/{name}", include_in_schema=False)
async def docs_asset(name: str) -> FileResponse:
    if name not in ("swagger-ui.css", "swagger-ui-bundle.js"):
        raise HTTPException(404, "Not found")
    return FileResponse(str(_SWAGGER / name), headers={"Cache-Control": "public, max-age=86400"})
