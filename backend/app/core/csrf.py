import hmac

from starlette.requests import HTTPConnection

from app.core.config import get_settings
from app.core.errors import Forbidden
from app.core.security import csrf_token

COOKIE = "__Host-dr_csrf"
HEADER = "X-CSRF-Token"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def check(conn: HTTPConnection, session_id: str) -> None:
    """Double submit bound to the session, plus the Origin allowlist when the browser sends one."""
    origin = conn.headers.get("origin")
    sent = conn.headers.get(HEADER, "").encode()
    cookie = conn.cookies.get(COOKIE, "").encode()
    expected = csrf_token(session_id).encode()
    if (
        (origin is not None and origin not in get_settings().allowed_origins)
        or not hmac.compare_digest(sent, expected)
        or not hmac.compare_digest(cookie, expected)
    ):
        raise Forbidden("This request could not be verified. Reload the page and try again.", "csrf_failed")
