"""CORS, headers, limits, error shape, health and documentation."""
import re

import pytest
from redis.exceptions import ConnectionError as RedisConnectionError
from sqlalchemy import select

from app.core import ratelimit
from app.models import AuditLog

PREFLIGHT = {"Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type,x-csrf-token"}


async def test_cors_allows_our_origin(anon_client):
    response = await anon_client.options("/api/v1/projects", headers={"Origin": "https://localhost"} | PREFLIGHT)
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "https://localhost"
    assert response.headers["access-control-allow-credentials"] == "true"


@pytest.mark.parametrize("origin", ["https://evil.example", "https://localhost.evil.example", "http://localhost", "null"])
async def test_cors_refuses_other_origins(anon_client, origin):
    preflight = await anon_client.options("/api/v1/projects", headers={"Origin": origin} | PREFLIGHT)
    assert preflight.status_code == 400
    simple = await anon_client.get("/api/v1/skills", headers={"Origin": origin})
    for response in (preflight, simple):
        assert "access-control-allow-origin" not in response.headers


@pytest.mark.parametrize("path", ["/api/health", "/api/v1/me", "/api/nope", "/api/v1/skills"])
async def test_security_headers_on_every_answer(anon_client, path):
    headers = (await anon_client.get(path)).headers
    assert headers["strict-transport-security"].startswith("max-age=31536000")
    assert headers["x-content-type-options"] == "nosniff"
    assert headers["x-frame-options"] == "DENY"
    assert headers["referrer-policy"] == "strict-origin-when-cross-origin"
    assert "camera=()" in headers["permissions-policy"]
    assert headers["content-security-policy"].startswith("default-src 'none'; frame-ancestors 'none'")
    assert headers["cache-control"] == "no-store"
    assert "server" not in headers


async def test_docs_work_without_a_cdn(anon_client):
    page = await anon_client.get("/api/docs")
    assert "script-src 'self';" in page.headers["content-security-policy"]
    for url in re.findall(r'(?:src|href)="([^"]+)"', page.text):
        if url != "data:,":
            assert url.startswith("/api/docs/")
            assert (await anon_client.get(url)).status_code == 200
    schema = (await anon_client.get("/api/openapi.json")).json()
    assert "/api/v1/projects" in schema["paths"]
    assert not any("internal" in p for p in schema["paths"])
    assert (await anon_client.get("/api/docs/..%2f__init__.py")).status_code == 404


async def test_validation_error_shape(client_for, make_user):
    client = client_for(await make_user("client"))
    response = await client.patch("/api/v1/me", json={"display_name": "x"})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"
    assert list(response.json()["error"]["fields"]) == ["display_name"]
    broken = await client.patch("/api/v1/me", content="{", headers={"Content-Type": "application/json"})
    assert (broken.status_code, list(broken.json()["error"]["fields"])) == (422, ["body"])


async def test_404_and_405_shape(anon_client):
    assert (await anon_client.get("/api/nope")).json()["error"]["code"] == "not_found"
    assert (await anon_client.delete("/api/health")).json()["error"]["code"] == "method_not_allowed"


async def test_unexpected_errors_leak_nothing(anon_client, monkeypatch, caplog):
    from app.services import users

    async def explode(*_):
        raise RuntimeError("secret internal detail")

    monkeypatch.setattr(users, "skills", explode)
    response = await anon_client.get("/api/v1/skills", headers={"Origin": "https://localhost"})
    assert response.status_code == 500
    assert response.json() == {"error": {"code": "internal_error", "message": "Something went wrong on our side."}}
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["access-control-allow-origin"] == "https://localhost"
    assert "secret internal detail" in caplog.text  # logged for us


async def test_body_limit(client_for, make_user):
    client = client_for(await make_user("client"))
    big = b"x" * (256 * 1024 + 1)
    assert (await client.patch("/api/v1/me", content=big)).status_code == 413

    async def chunks():
        for _ in range(5):
            yield b"x" * 64 * 1024

    response = await client.patch("/api/v1/me", content=chunks())  # no Content-Length
    assert (response.status_code, response.json()["error"]["code"]) == (413, "payload_too_large")


async def test_nul_byte_in_query_is_a_client_error(anon_client):
    assert (await anon_client.get("/api/v1/freelancers?q=%00")).status_code == 400


async def test_rate_limit_per_ip_and_per_user(anon_client, new_client, client_for, make_user, monkeypatch, db):
    monkeypatch.setitem(ratelimit.LIMITS, "api", (3, 60))
    codes = [(await anon_client.get("/api/v1/skills")).status_code for _ in range(5)]
    assert codes == [200, 200, 200, 429, 429]
    blocked = await anon_client.get("/api/v1/skills")
    assert blocked.json()["error"]["code"] == "rate_limited"
    assert 1 <= int(blocked.headers["retry-after"]) <= 60
    entries = list(await db.scalars(select(AuditLog).where(AuditLog.action == "security.rate_limited")))
    assert len(entries) == 1
    # Another address and a signed-in user behind the blocked address are not affected.
    assert (await new_client(ip="10.0.0.2").get("/api/v1/skills")).status_code == 200
    user = client_for(await make_user("client"))
    assert [(await user.get("/api/v1/me")).status_code for _ in range(4)] == [200, 200, 200, 429]


async def test_invalid_tokens_count_against_the_ip(new_client, monkeypatch):
    monkeypatch.setitem(ratelimit.LIMITS, "api", (3, 60))
    client = new_client(headers={"Authorization": "Bearer not.a.token"})
    assert [(await client.get("/api/v1/me")).status_code for _ in range(4)] == [401, 401, 401, 429]


async def test_rate_limit_window_expires(redis, monkeypatch):
    monkeypatch.setitem(ratelimit.LIMITS, "api", (1, 60))
    await ratelimit.hit(redis, "api", "x")
    with pytest.raises(ratelimit.RateLimited):
        await ratelimit.hit(redis, "api", "x")
    assert 0 < await redis.ttl("rl:api:x") <= 60
    await redis.delete("rl:api:x")
    await ratelimit.hit(redis, "api", "x")


async def test_redis_outage_fails_closed(anon_client, monkeypatch):
    async def down(*_):
        raise RedisConnectionError

    monkeypatch.setattr(ratelimit, "hit", down)
    response = await anon_client.get("/api/v1/skills")
    assert (response.status_code, response.json()["error"]["code"]) == (503, "service_unavailable")


async def test_health(anon_client):
    assert (await anon_client.get("/api/health")).json() == {"status": "ok"}
    assert (await anon_client.get("/api/health/ready")).json() == {"status": "ok", "database": "ok", "redis": "ok"}
