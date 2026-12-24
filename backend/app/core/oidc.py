"""Everything that talks to Keycloak: token validation, the code flow and the admin API."""
import asyncio
import time
from typing import Any
from urllib.parse import urlencode
from uuid import UUID

import httpx
import jwt
from redis.asyncio import Redis

from app.core.config import get_settings
from app.core.errors import InvalidToken, Unavailable
from app.core.security import pkce_challenge
from app.models import Role

http = httpx.AsyncClient(timeout=httpx.Timeout(5, connect=3), follow_redirects=False)

JWKS_TTL = 3600
JWKS_MIN_INTERVAL = 30
# Longer than any access token lives, so a revocation always outlives the tokens it covers.
REVOCATION_TTL = 3600


class KeycloakUnavailable(Unavailable):
    code = "auth_unavailable"

    def __init__(self) -> None:
        super().__init__("Sign-in is temporarily unavailable. Please try again shortly.", headers={"Retry-After": "5"})


class GrantRejected(Exception):
    """Keycloak refused the code or the refresh token."""


async def request(method: str, url: str, **kwargs: Any) -> httpx.Response:
    try:
        # httpx timeouts are per phase; this bounds the whole exchange.
        async with asyncio.timeout(10):
            response = await http.request(method, url, **kwargs)
    except (httpx.HTTPError, TimeoutError) as exc:
        raise KeycloakUnavailable from exc
    if response.status_code >= 500:
        raise KeycloakUnavailable
    return response


class Jwks:
    """Signing keys by kid. An unknown kid triggers a refetch (key rotation), at most every JWKS_MIN_INTERVAL
    seconds so forged kids cannot be used to hammer Keycloak."""

    def __init__(self) -> None:
        self._keys: dict[str, jwt.PyJWK] = {}
        self._fetched = self._attempted = float("-inf")
        self._lock = asyncio.Lock()

    async def _refresh(self) -> None:
        self._attempted = time.monotonic()
        response = await request("GET", f"{get_settings().internal_realm_url}/protocol/openid-connect/certs")
        if response.status_code != 200:
            raise KeycloakUnavailable
        self._keys = {
            k["kid"]: jwt.PyJWK(k, algorithm="RS256")
            for k in response.json()["keys"] if k.get("kty") == "RSA" and k.get("use", "sig") == "sig" and "kid" in k
        }
        self._fetched = time.monotonic()

    async def key(self, kid: str) -> jwt.PyJWK | None:
        if kid in self._keys and time.monotonic() - self._fetched < JWKS_TTL:
            return self._keys[kid]
        async with self._lock:
            now = time.monotonic()
            stale = kid not in self._keys or now - self._fetched >= JWKS_TTL
            if stale and now - self._attempted >= JWKS_MIN_INTERVAL:
                try:
                    await self._refresh()
                except KeycloakUnavailable:
                    # A known key stays good through a short Keycloak outage.
                    if kid not in self._keys:
                        raise
            elif not self._keys:
                raise KeycloakUnavailable
        return self._keys.get(kid)


jwks = Jwks()


async def _decode(token: str, audience: str) -> dict[str, Any]:
    try:
        header = jwt.get_unverified_header(token)
    except jwt.InvalidTokenError as exc:
        raise InvalidToken("malformed") from exc
    # Pinned here and in decode(): the token never chooses its own algorithm.
    if header.get("alg") != "RS256" or not isinstance(header.get("kid"), str):
        raise InvalidToken("algorithm")
    key = await jwks.key(header["kid"])
    if key is None:
        raise InvalidToken("unknown_key")
    try:
        claims = jwt.decode(
            token, key.key, algorithms=["RS256"], audience=audience, issuer=get_settings().issuer, leeway=5,
            options={"require": ["exp", "iat", "iss", "aud", "sub"]},
        )
        UUID(claims["sub"])
    except jwt.ExpiredSignatureError as exc:
        raise InvalidToken("expired") from exc
    except jwt.InvalidAudienceError as exc:
        raise InvalidToken("audience") from exc
    except jwt.InvalidIssuerError as exc:
        raise InvalidToken("issuer") from exc
    except jwt.InvalidSignatureError as exc:
        raise InvalidToken("signature") from exc
    except (jwt.InvalidTokenError, ValueError) as exc:
        raise InvalidToken("claims") from exc
    return claims


async def validate_access_token(token: str, redis: Redis) -> dict[str, Any]:
    """The one validator, for cookie sessions and Bearer tokens alike."""
    claims = await _decode(token, get_settings().oidc_audience)
    if claims.get("typ") != "Bearer":
        raise InvalidToken("type")
    if await is_revoked(redis, claims):
        raise InvalidToken("revoked")
    return claims


async def validate_id_token(token: str, nonce: str) -> dict[str, Any]:
    claims = await _decode(token, get_settings().oidc_client_id)
    if claims.get("nonce") != nonce:
        raise InvalidToken("nonce")
    if claims.get("azp", get_settings().oidc_client_id) != get_settings().oidc_client_id:
        raise InvalidToken("audience")
    return claims


def token_roles(claims: dict[str, Any]) -> set[Role]:
    """Application roles only; Keycloak adds its own such as offline_access."""
    access = claims.get("realm_access")
    names = access.get("roles", []) if isinstance(access, dict) else []
    return {r for r in Role if r.value in names}


# Revocation list


async def is_revoked(redis: Redis, claims: dict[str, Any]) -> bool:
    jti, sid, user = await redis.mget(
        f"revoked:jti:{claims.get('jti')}", f"revoked:sid:{claims.get('sid')}", f"revoked:user:{claims['sub']}",
    )
    return bool(jti or sid or (user and claims["iat"] <= int(user)))


async def revoke_claims(redis: Redis, claims: dict[str, Any]) -> None:
    """One sign-in: this token and every other one issued for the same Keycloak session."""
    for kind in ("jti", "sid"):
        if claims.get(kind):
            await redis.set(f"revoked:{kind}:{claims[kind]}", "1", ex=REVOCATION_TTL)


async def revoke_user(redis: Redis, user_id: UUID) -> None:
    """Everything issued to this user until now."""
    await redis.set(f"revoked:user:{user_id}", int(time.time()), ex=REVOCATION_TTL)


# Authorization code flow


def callback_url() -> str:
    return f"{get_settings().public_url}/api/v1/auth/callback"


def authorization_url(*, state: str, nonce: str, verifier: str, register: bool) -> str:
    settings = get_settings()
    endpoint = "registrations" if register else "auth"
    return f"{settings.issuer}/protocol/openid-connect/{endpoint}?" + urlencode({
        "client_id": settings.oidc_client_id, "response_type": "code", "scope": "openid profile email",
        "redirect_uri": callback_url(), "state": state, "nonce": nonce,
        "code_challenge": pkce_challenge(verifier), "code_challenge_method": "S256",
    })


async def _client_post(endpoint: str, data: dict[str, str]) -> httpx.Response:
    settings = get_settings()
    return await request(
        "POST", f"{settings.internal_realm_url}/protocol/openid-connect/{endpoint}",
        data=data | {"client_id": settings.oidc_client_id, "client_secret": settings.oidc_client_secret},
    )


async def _tokens(data: dict[str, str]) -> dict[str, Any]:
    response = await _client_post("token", data)
    if response.status_code != 200:
        raise GrantRejected
    return response.json()


async def exchange_code(code: str, verifier: str) -> dict[str, Any]:
    return await _tokens({"grant_type": "authorization_code", "code": code, "redirect_uri": callback_url(), "code_verifier": verifier})


async def refresh(refresh_token: str) -> dict[str, Any]:
    return await _tokens({"grant_type": "refresh_token", "refresh_token": refresh_token})


async def end_session(refresh_token: str) -> None:
    """Ends the Keycloak session, which also kills its refresh tokens."""
    response = await _client_post("logout", {"refresh_token": refresh_token})
    # 400 means the token is already dead, which is what we want.
    if response.status_code not in (200, 204, 400):
        raise KeycloakUnavailable


# Admin API, as the dealrush-admin service account


class KeycloakAdmin:
    def __init__(self) -> None:
        self._token, self._expires = "", 0.0

    async def _bearer(self) -> str:
        if time.monotonic() >= self._expires:
            settings = get_settings()
            response = await request("POST", f"{settings.internal_realm_url}/protocol/openid-connect/token", data={
                "grant_type": "client_credentials", "client_id": settings.keycloak_admin_client_id,
                "client_secret": settings.keycloak_admin_client_secret,
            })
            if response.status_code != 200:
                raise KeycloakUnavailable
            body = response.json()
            self._token, self._expires = body["access_token"], time.monotonic() + body["expires_in"] - 15
        return self._token

    async def _call(self, method: str, path: str, **kwargs: Any) -> httpx.Response:
        settings = get_settings()
        url = f"{settings.keycloak_internal_url}/admin/realms/{settings.keycloak_realm}{path}"
        response = await request(method, url, headers={"Authorization": f"Bearer {await self._bearer()}"}, **kwargs)
        if response.status_code == 401:  # for example after Keycloak restarted with new keys
            self._expires = 0
            response = await request(method, url, headers={"Authorization": f"Bearer {await self._bearer()}"}, **kwargs)
        if response.status_code >= 400:
            raise KeycloakUnavailable
        return response

    async def set_role(self, user_id: UUID, role: Role) -> None:
        """Leave the user with exactly one application role, also after an earlier attempt that failed halfway."""
        path = f"/users/{user_id}/role-mappings/realm"
        current = [r for r in (await self._call("GET", path)).json() if r["name"] in set(Role)]
        if extra := [r for r in current if r["name"] != role]:
            await self._call("DELETE", path, json=extra)
        if not any(r["name"] == role for r in current):
            wanted = (await self._call("GET", f"/roles/{role.value}")).json()
            await self._call("POST", path, json=[{"id": wanted["id"], "name": wanted["name"]}])

    async def set_enabled(self, user_id: UUID, enabled: bool) -> None:
        # The representation is sent back whole: a partial PUT may clear profile attributes.
        user = (await self._call("GET", f"/users/{user_id}")).json()
        await self._call("PUT", f"/users/{user_id}", json=user | {"enabled": enabled})

    async def logout_user(self, user_id: UUID) -> None:
        await self._call("POST", f"/users/{user_id}/logout")


admin = KeycloakAdmin()
