class AppError(Exception):
    """Raised by services; the handler in main.py renders {"error": {...}}."""

    status = 400
    code = "bad_request"

    def __init__(self, message: str, code: str | None = None, headers: dict[str, str] | None = None):
        super().__init__(message)
        self.message = message
        self.code = code or self.code
        self.headers = headers


class Unauthorized(AppError):
    status, code = 401, "unauthorized"


class InvalidToken(Unauthorized):
    """A credential was presented and refused. `reason` goes to the audit log, never to the client."""

    code = "invalid_token"

    def __init__(self, reason: str):
        super().__init__("Your credentials are not valid. Please sign in again.")
        self.reason = reason


class Forbidden(AppError):
    status, code = 403, "forbidden"


class NotFound(AppError):
    """Also used when a resource exists but is not the caller's, so ids cannot be probed."""

    status, code = 404, "not_found"


class Conflict(AppError):
    status, code = 409, "conflict"


class RateLimited(AppError):
    status, code = 429, "rate_limited"
    limit_name = ""
    first_block = False  # true once per window, so a flood does not flood the audit log


class Unavailable(AppError):
    status, code = 503, "service_unavailable"
