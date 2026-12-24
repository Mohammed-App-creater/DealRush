"""Shared fixtures. Everything runs in one event loop against real PostgreSQL and Redis; only Keycloak is faked.

    user = await make_user("client")            # row plus profile, committed
    client = client_for(user)                   # Bearer token
    client = await session_client_for(user)     # cookie session plus CSRF header
"""
import json
import os
import subprocess
import sys
import time
import zlib
from urllib.parse import parse_qs, urlsplit, urlunsplit
from uuid import uuid4

# Before any app import: settings are read once. Each TEST_DB_NAME gets its own database and Redis number,
# so parallel runs do not see each other.
DB_NAME = os.environ.get("TEST_DB_NAME", "dealrush_test")
if "dealrush" not in DB_NAME or DB_NAME == "dealrush":
    raise RuntimeError("Refusing to wipe a database that is not a test database")
os.environ["DATABASE_URL"] = urlunsplit(urlsplit(os.environ["DATABASE_URL"])._replace(path=f"/{DB_NAME}"))
if urlsplit(os.environ["REDIS_URL"]).path in ("", "/", "/0"):
    os.environ["REDIS_URL"] = urlunsplit(urlsplit(os.environ["REDIS_URL"])._replace(path=f"/{zlib.crc32(DB_NAME.encode()) % 15 + 1}"))

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from sqlalchemy import text

from app.core import csrf, oidc, sessions
from app.core.config import get_settings
from app.core.db import SessionLocal, engine
from app.core.redis import redis_client
from app.core.security import csrf_token
from app.models import Base, ClientProfile, FreelancerProfile, Role, User, UserStatus

BASE_URL = "https://localhost"
KID = "test-key"
KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


def sign(claims: dict, key=KEY, kid: str = KID, algorithm: str = "RS256") -> str:
    return jwt.encode(claims, key, algorithm=algorithm, headers={"kid": kid})


def access_claims(user_id, role: str | None, **overrides) -> dict:
    """Claims shaped like a Keycloak access token. Pass name=None to leave a claim out."""
    now = int(time.time())
    claims = {
        "iss": get_settings().issuer, "aud": [get_settings().oidc_audience, "account"], "sub": str(user_id), "typ": "Bearer",
        "azp": "dealrush-web", "iat": now, "exp": now + 300, "jti": str(uuid4()), "sid": str(uuid4()),
        "realm_access": {"roles": ["offline_access", *([role] if role else [])]},
    } | overrides
    return {k: v for k, v in claims.items() if v is not None}


class FakeKeycloak:
    """Answers the calls the backend makes. Tests change the attributes to simulate failures."""

    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.down = False
        self.jwks = [json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(KEY.public_key())) | {"kid": KID, "use": "sig", "alg": "RS256"}]
        self.codes: dict[str, dict] = {}  # code -> token response
        self.refresh_tokens: dict[str, dict] = {}  # single use, like Keycloak with rotation on
        self.roles: dict[str, set[str]] = {}
        self.enabled: dict[str, bool] = {}
        self.ended: list[str] = []

    def tokens(self, user_id, role: str | None = None, **id_claims) -> dict:
        refresh, sid = str(uuid4()), str(uuid4())
        self.refresh_tokens[refresh] = {"user_id": str(user_id), "role": role, "sid": sid}
        claims = access_claims(user_id, None) | {"aud": get_settings().oidc_client_id, "typ": "ID"} | id_claims
        return {
            "access_token": sign(access_claims(user_id, role, sid=sid)), "refresh_token": refresh, "expires_in": 300,
            "id_token": sign(claims),
        }

    def calls(self, method: str, suffix: str) -> list[httpx.Request]:
        return [r for r in self.requests if r.method == method and r.url.path.endswith(suffix)]

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.down:
            raise httpx.ConnectError("down")
        path = request.url.path
        if path.endswith("/openid-connect/certs"):
            return httpx.Response(200, json={"keys": self.jwks})
        if path.endswith("/openid-connect/token"):
            return self._token({k: v[0] for k, v in parse_qs(request.content.decode()).items()})
        if path.endswith("/openid-connect/logout"):
            self.ended.append(parse_qs(request.content.decode())["refresh_token"][0])
            return httpx.Response(204)
        if "/admin/realms/" in path:
            return self._admin(request, path.split("/admin/realms/dealrush")[1])
        return httpx.Response(404)

    def _token(self, form: dict[str, str]) -> httpx.Response:
        if form["grant_type"] == "client_credentials":
            return httpx.Response(200, json={"access_token": "service-account", "expires_in": 60})
        if form["grant_type"] == "authorization_code" and (tokens := self.codes.pop(form["code"], None)):
            return httpx.Response(200, json=tokens)
        if form["grant_type"] == "refresh_token" and (known := self.refresh_tokens.pop(form["refresh_token"], None)):
            role = next(iter(self.roles.get(known["user_id"], ())), known["role"])
            return httpx.Response(200, json=self.tokens(known["user_id"], role))
        return httpx.Response(400, json={"error": "invalid_grant"})

    def _admin(self, request: httpx.Request, path: str) -> httpx.Response:
        if request.headers["authorization"] != "Bearer service-account":
            return httpx.Response(401)
        parts = path.strip("/").split("/")
        if parts[0] == "roles":
            return httpx.Response(200, json={"id": f"id-{parts[1]}", "name": parts[1]})
        user_id = parts[1]
        roles = self.roles.setdefault(user_id, set())
        if path.endswith("/role-mappings/realm"):
            if request.method == "GET":
                return httpx.Response(200, json=[{"id": f"id-{r}", "name": r} for r in roles])
            names = {r["name"] for r in json.loads(request.content)}
            self.roles[user_id] = roles | names if request.method == "POST" else roles - names
            return httpx.Response(204)
        if path.endswith("/logout"):
            return httpx.Response(204)
        if request.method == "GET":
            return httpx.Response(200, json={"id": user_id, "enabled": self.enabled.get(user_id, True), "firstName": "Test"})
        self.enabled[user_id] = json.loads(request.content)["enabled"]
        return httpx.Response(204)


@pytest.fixture(scope="session", autouse=True)
async def _schema():
    """A schema built by the real migrations, once per run."""
    async with engine.begin() as conn:
        await conn.execute(text("DROP SCHEMA public CASCADE"))
        await conn.execute(text("CREATE SCHEMA public"))
    subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], check=True)  # noqa: ASYNC221
    yield
    await engine.dispose()
    await redis_client.aclose()


@pytest.fixture(autouse=True)
async def _clean(_schema):
    """Services commit for real, so every test starts from empty tables."""
    tables = ", ".join(f'"{t.name}"' for t in Base.metadata.sorted_tables)
    async with engine.begin() as conn:
        await conn.execute(text(f"TRUNCATE {tables} CASCADE"))
    await redis_client.flushdb()


@pytest.fixture(autouse=True)
async def keycloak(monkeypatch):
    fake = FakeKeycloak()
    http = httpx.AsyncClient(transport=httpx.MockTransport(fake))
    monkeypatch.setattr(oidc, "http", http)
    monkeypatch.setattr(oidc, "jwks", oidc.Jwks())
    monkeypatch.setattr(oidc, "admin", oidc.KeycloakAdmin())
    yield fake
    await http.aclose()


@pytest.fixture
async def db():
    async with SessionLocal() as session:
        yield session


@pytest.fixture
def redis():
    return redis_client


@pytest.fixture
def app():
    from app.main import app

    return app


@pytest.fixture
async def new_client(app):
    """Factory for clients that talk to the app in process; closed after the test."""
    clients = []

    def make(ip: str = "127.0.0.1", **kwargs) -> httpx.AsyncClient:
        client = httpx.AsyncClient(transport=httpx.ASGITransport(app, client=(ip, 1234)), base_url=BASE_URL, **kwargs)
        clients.append(client)
        return client

    yield make
    for client in clients:
        await client.aclose()


@pytest.fixture
def anon_client(new_client):
    return new_client()


@pytest.fixture
def make_user(db):
    async def make(role: Role | str | None, **kw) -> User:
        user_id = kw.pop("id", None) or uuid4()
        role = Role(role) if role else None
        user = User(**{
            "id": user_id, "email": f"{user_id}@example.com", "display_name": f"Test {role or 'user'}",
            "role": role, "status": UserStatus.active,
        } | kw)
        db.add(user)
        await db.flush()
        if role is Role.freelancer:
            db.add(FreelancerProfile(user_id=user.id, headline="Test freelancer"))
        elif role is Role.client:
            db.add(ClientProfile(user_id=user.id, company_name="Test company"))
        await db.commit()
        return user

    return make


@pytest.fixture
def client_for(new_client):
    def make(user: User, **claims) -> httpx.AsyncClient:
        token = sign(access_claims(user.id, user.role, **claims))
        return new_client(headers={"Authorization": f"Bearer {token}"})

    return make


@pytest.fixture
def session_client_for(new_client, keycloak, redis):
    async def make(user: User, **tokens) -> httpx.AsyncClient:
        issued = keycloak.tokens(user.id, user.role) | tokens
        session_id = await sessions.create(redis, user.id, issued, "127.0.0.1", "pytest")
        csrf_value = csrf_token(session_id)
        return new_client(
            cookies={sessions.COOKIE: session_id, csrf.COOKIE: csrf_value},
            headers={csrf.HEADER: csrf_value, "Origin": BASE_URL},
        )

    return make
