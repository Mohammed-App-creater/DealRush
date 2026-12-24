"""The JWT validator, exercised through a real endpoint."""
import base64
import json
import time

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from sqlalchemy import select

from app.core import oidc
from app.models import AuditLog
from tests.conftest import KEY, access_claims, sign


@pytest.fixture
async def user(make_user):
    return await make_user("client")


async def get_me(client, token):
    return await client.get("/api/v1/me", headers={"Authorization": f"Bearer {token}"})


async def rejected(client, db, token, reason):
    response = await get_me(client, token)
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "invalid_token"
    entry = await db.scalar(select(AuditLog).where(AuditLog.action == "auth.token_rejected"))
    assert entry.detail["reason"] == reason
    assert token not in json.dumps(entry.detail)


async def test_valid_token(anon_client, user):
    response = await get_me(anon_client, sign(access_claims(user.id, "client")))
    assert response.status_code == 200
    assert response.json() == {
        "id": str(user.id), "display_name": user.display_name, "avatar_url": None, "email": user.email, "role": "client",
        "status": "active", "created_at": response.json()["created_at"],
    }


async def test_missing_token(anon_client):
    response = await anon_client.get("/api/v1/me")
    assert response.status_code == 401
    assert response.json() == {"error": {"code": "unauthorized", "message": "Please sign in to continue."}}


@pytest.mark.parametrize(("claims", "reason"), [
    ({"iss": "https://evil.example/realms/dealrush"}, "issuer"),
    ({"iss": None}, "claims"),
    ({"aud": "account"}, "audience"),
    ({"aud": "dealrush-web"}, "audience"),
    ({"aud": None}, "claims"),
    ({"iat": int(time.time()) - 900, "exp": int(time.time()) - 600}, "expired"),
    ({"exp": None}, "claims"),
    ({"typ": "ID"}, "type"),
    ({"sub": "not-a-uuid"}, "claims"),
])
async def test_bad_claims(anon_client, db, user, claims, reason):
    await rejected(anon_client, db, sign(access_claims(user.id, "client", **claims)), reason)


async def test_signed_by_another_key(anon_client, db, user):
    other = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    await rejected(anon_client, db, sign(access_claims(user.id, "client"), key=other), "signature")


async def test_tampered_payload(anon_client, db, user):
    head, _, signature = sign(access_claims(user.id, "client")).split(".")
    forged = base64.urlsafe_b64encode(json.dumps(access_claims(user.id, "admin")).encode()).rstrip(b"=").decode()
    await rejected(anon_client, db, f"{head}.{forged}.{signature}", "signature")


async def test_alg_none(anon_client, db, user):
    token = jwt.encode(access_claims(user.id, "client"), None, algorithm="none", headers={"kid": "test-key"})
    await rejected(anon_client, db, token, "algorithm")


async def test_hs256_signed_with_the_public_key(anon_client, db, user):
    """Algorithm confusion: the public key is public, so it must never work as an HMAC secret."""
    import hashlib
    import hmac

    public = KEY.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)

    def b64(raw: bytes) -> str:
        return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()

    body = b64(json.dumps({"alg": "HS256", "typ": "JWT", "kid": "test-key"}).encode())
    body += "." + b64(json.dumps(access_claims(user.id, "client")).encode())
    await rejected(anon_client, db, f"{body}.{b64(hmac.new(public, body.encode(), hashlib.sha256).digest())}", "algorithm")


async def test_garbage(anon_client, db, user):
    await rejected(anon_client, db, "not.a.token", "malformed")


async def test_unknown_subject(anon_client, db):
    await rejected(anon_client, db, sign(access_claims("00000000-0000-4000-8000-00000000dead", "client")), "unknown_user")


async def test_revoked_token(anon_client, db, redis, user):
    claims = access_claims(user.id, "client")
    assert (await get_me(anon_client, sign(claims))).status_code == 200
    await oidc.revoke_claims(redis, {"jti": claims["jti"]})
    await rejected(anon_client, db, sign(claims), "revoked")


async def test_bearer_logout_revokes_the_token(client_for, user):
    client = client_for(user)
    assert (await client.post("/api/v1/auth/logout")).status_code == 204
    assert (await client.get("/api/v1/me")).status_code == 401


async def test_role_in_token_must_match_database(client_for, make_user):
    user = await make_user("freelancer")
    for forged in ({"roles": ["admin"]}, {"roles": ["freelancer", "admin"]}, {"roles": []}):
        response = await client_for(user, realm_access=forged).get("/api/v1/me")
        assert (response.status_code, response.json()["error"]["code"]) == (403, "role_mismatch")


async def test_keys_are_cached_and_rotation_is_followed(anon_client, keycloak, user, monkeypatch):
    for _ in range(3):
        await get_me(anon_client, sign(access_claims(user.id, "client")))
    assert len(keycloak.calls("GET", "/certs")) == 1

    new = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    token = sign(access_claims(user.id, "client"), key=new, kid="rotated")
    keycloak.jwks.append(json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(new.public_key())) | {"kid": "rotated", "use": "sig"})
    assert (await get_me(anon_client, token)).status_code == 401  # within the minimum interval: no refetch
    assert len(keycloak.calls("GET", "/certs")) == 1
    monkeypatch.setattr(oidc, "JWKS_MIN_INTERVAL", 0)
    assert (await get_me(anon_client, token)).status_code == 200
    assert len(keycloak.calls("GET", "/certs")) == 2


async def test_keycloak_down_without_keys_is_503(anon_client, keycloak, user):
    keycloak.down = True
    response = await get_me(anon_client, sign(access_claims(user.id, "client")))
    assert (response.status_code, response.json()["error"]["code"]) == (503, "auth_unavailable")


async def test_known_keys_survive_a_keycloak_outage(anon_client, keycloak, user, monkeypatch):
    token = sign(access_claims(user.id, "client"))
    assert (await get_me(anon_client, token)).status_code == 200
    keycloak.down = True
    monkeypatch.setattr(oidc, "JWKS_TTL", 0)
    monkeypatch.setattr(oidc, "JWKS_MIN_INTERVAL", 0)
    assert (await get_me(anon_client, token)).status_code == 200


def test_fake_uses_httpx_mock_only():
    assert isinstance(oidc.http._transport, httpx.MockTransport)
