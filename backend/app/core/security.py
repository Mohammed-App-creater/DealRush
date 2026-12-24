"""Small primitives: hashing, encryption, CSRF tokens and safe redirects."""
import base64
import hashlib
import hmac
import secrets
from functools import lru_cache
from urllib.parse import urlsplit

from cryptography.fernet import Fernet

from app.core.config import get_settings


def _key(purpose: str) -> bytes:
    """A separate key per purpose, all derived from the one configured secret."""
    return hmac.new(get_settings().session_encryption_key.encode(), purpose.encode(), hashlib.sha256).digest()


@lru_cache
def _fernet() -> Fernet:
    return Fernet(base64.urlsafe_b64encode(_key("session-tokens")))


def encrypt(value: str) -> str:
    return _fernet().encrypt(value.encode()).decode()


def decrypt(value: str) -> str:
    return _fernet().decrypt(value.encode()).decode()


def random_token() -> str:
    return secrets.token_urlsafe(32)


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def csrf_token(session_id: str) -> str:
    """Bound to the session, so a token planted from another session is useless."""
    return hmac.new(_key("csrf"), session_id.encode(), hashlib.sha256).hexdigest()


def pkce_challenge(verifier: str) -> str:
    return base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()


def safe_next(value: str | None, default: str = "/dashboard") -> str:
    """Only a path on this site. Browsers read '\\\\' as '/' and drop tabs and newlines, so both are refused."""
    if not value or len(value) > 500 or not value.startswith("/") or value.startswith("//"):
        return default
    if "\\" in value or any(ord(c) <= 32 or ord(c) == 127 for c in value):
        return default
    parts = urlsplit(value)
    if parts.scheme or parts.netloc or parts.path.startswith(("/api/", "/auth/")):
        return default
    return value
