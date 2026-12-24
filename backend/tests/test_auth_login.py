"""Registration and login through the authorization code flow, against a stubbed Keycloak."""
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.core import oidc, sessions
from app.core.security import pkce_challenge, safe_next
from app.models import AuditLog, FreelancerProfile, User, UserStatus


async def start(client, **params):
    response = await client.get("/api/v1/auth/login", params=params)
    assert response.status_code == 302
    url = urlsplit(response.headers["location"])
    return url, {k: v[0] for k, v in parse_qs(url.query).items()}


async def finish(client, keycloak, query, user_id, role=None, state=None, **id_claims):
    keycloak.codes["the-code"] = keycloak.tokens(
        user_id, role, **{"nonce": query["nonce"], "email": f"{user_id}@example.com", "name": "New Person"} | id_claims)
    return await client.get("/api/v1/auth/callback", params={"code": "the-code", "state": state or query["state"]})


async def failure(db, response, code, reason):
    assert response.status_code == 302
    assert response.headers["location"] == f"/?auth_error={code}"
    assert sessions.COOKIE not in response.headers.get("set-cookie", "")
    entry = await db.scalar(select(AuditLog).where(AuditLog.action == "auth.login_failed"))
    assert entry.detail == {"reason": reason}


async def test_login_redirect(anon_client):
    url, query = await start(anon_client, next="/projects")
    assert f"{url.scheme}://{url.netloc}{url.path}" == "https://localhost/auth/realms/dealrush/protocol/openid-connect/auth"
    assert query["response_type"] == "code"
    assert query["redirect_uri"] == "https://localhost/api/v1/auth/callback"
    assert query["code_challenge_method"] == "S256"
    url, _ = await start(anon_client, mode="register")
    assert url.path.endswith("/registrations")


async def test_first_login_registers_the_user(anon_client, keycloak, db):
    user_id = uuid4()
    _, query = await start(anon_client, next="/projects?q=a")
    response = await finish(anon_client, keycloak, query, user_id)
    assert response.headers["location"] == "/onboarding"

    cookies = response.headers.get_list("set-cookie")
    session = next(c for c in cookies if c.startswith("__Host-dr_session="))
    assert all(flag in session for flag in ("HttpOnly", "Secure", "SameSite=lax", "Path=/"))
    assert "Domain" not in session
    csrf = next(c for c in cookies if c.startswith("__Host-dr_csrf="))
    assert "Secure" in csrf and "HttpOnly" not in csrf

    me = (await anon_client.get("/api/v1/me")).json()
    assert (me["id"], me["role"], me["display_name"]) == (str(user_id), None, "New Person")
    form = parse_qs(keycloak.calls("POST", "/token")[0].content.decode())
    assert pkce_challenge(form["code_verifier"][0]) == query["code_challenge"]
    actions = set(await db.scalars(select(AuditLog.action)))
    assert {"auth.registered", "auth.login"} <= actions


async def test_returning_user_goes_to_next(anon_client, keycloak, make_user):
    user = await make_user("client")
    _, query = await start(anon_client, next="/projects?q=a")
    response = await finish(anon_client, keycloak, query, user.id, "client")
    assert response.headers["location"] == "/projects?q=a"


async def test_tokens_are_encrypted_and_never_reach_the_browser(anon_client, keycloak, make_user, redis):
    user = await make_user("client")
    _, query = await start(anon_client)
    response = await finish(anon_client, keycloak, query, user.id, "client")
    session_id = anon_client.cookies[sessions.COOKIE]
    stored = {}
    for key in await redis.keys("session:*"):
        stored = await redis.hgetall(key)
        assert session_id not in key
    assert "eyJ" not in str(stored) and session_id not in str(stored)
    assert "eyJ" not in str(response.headers)
    assert (await sessions.load(redis, session_id)).access.startswith("eyJ")


async def test_unknown_state(anon_client, keycloak, db):
    _, query = await start(anon_client)
    await failure(db, await finish(anon_client, keycloak, query, uuid4(), state="other"), "login_expired", "unknown_state")
    assert not keycloak.calls("POST", "/token")


async def test_state_from_another_browser(anon_client, new_client, keycloak, db):
    """Login CSRF: a victim's browser must not finish an attempt the attacker started."""
    _, query = await start(anon_client)
    response = await finish(new_client(), keycloak, query, uuid4())
    await failure(db, response, "login_expired", "state_not_bound_to_browser")


async def test_state_is_single_use(anon_client, keycloak, db):
    _, query = await start(anon_client)
    binding = dict(anon_client.cookies)
    assert (await finish(anon_client, keycloak, query, uuid4())).headers["location"] == "/onboarding"
    anon_client.cookies.update(binding)
    await failure(db, await finish(anon_client, keycloak, query, uuid4()), "login_expired", "unknown_state")


async def test_nonce_mismatch(anon_client, keycloak, db):
    _, query = await start(anon_client)
    response = await finish(anon_client, keycloak, query, uuid4(), nonce="replayed")
    await failure(db, response, "login_failed", "token_nonce")
    assert await db.scalar(select(User)) is None
    assert keycloak.ended  # the Keycloak session does not linger


async def test_id_token_for_another_client(anon_client, keycloak, db):
    _, query = await start(anon_client)
    await failure(db, await finish(anon_client, keycloak, query, uuid4(), aud="other-app"), "login_failed", "token_audience")


async def test_mixed_up_issuer(anon_client, db):
    _, query = await start(anon_client)
    response = await anon_client.get(
        "/api/v1/auth/callback", params={"code": "x", "state": query["state"], "iss": "https://evil.example"})
    await failure(db, response, "login_failed", "issuer")


async def test_rejected_code(anon_client, db):
    _, query = await start(anon_client)
    response = await anon_client.get("/api/v1/auth/callback", params={"code": "bad", "state": query["state"]})
    await failure(db, response, "login_failed", "code_rejected")


async def test_keycloak_down_during_login(anon_client, keycloak):
    _, query = await start(anon_client)
    keycloak.down = True
    response = await anon_client.get("/api/v1/auth/callback", params={"code": "x", "state": query["state"]})
    assert response.headers["location"] == "/?auth_error=auth_unavailable"


async def test_suspended_user_gets_no_session(anon_client, keycloak, make_user, db, redis):
    user = await make_user("client", status=UserStatus.suspended)
    _, query = await start(anon_client)
    await failure(db, await finish(anon_client, keycloak, query, user.id, "client"), "account_suspended", "account_suspended")
    assert not await redis.keys("session:*")


async def test_email_of_another_account_is_not_linked(anon_client, keycloak, make_user, db):
    victim = await make_user("client")
    _, query = await start(anon_client)
    response = await finish(anon_client, keycloak, query, uuid4(), email=victim.email)
    await failure(db, response, "account_conflict", "account_conflict")


async def test_role_from_keycloak_is_adopted_for_a_new_row(anon_client, keycloak, db):
    user_id = uuid4()
    _, query = await start(anon_client, next="/dashboard")
    response = await finish(anon_client, keycloak, query, user_id, "freelancer")
    assert response.headers["location"] == "/dashboard"
    assert await db.get(FreelancerProfile, user_id)


async def test_new_login_replaces_the_old_session(anon_client, keycloak, make_user, redis):
    user = await make_user("client")
    for _ in range(2):
        _, query = await start(anon_client)
        await finish(anon_client, keycloak, query, user.id, "client")
    assert len(await sessions.list_for(redis, user.id)) == 1


@pytest.mark.parametrize("target", [
    "https://evil.example", "//evil.example", "///evil.example", "/\\evil.example", "\\\\evil.example", "/\t/evil.example",
    "javascript:alert(1)",
    "evil.example", "/api/v1/auth/login", "/auth/realms/x", "/" + "a" * 600, "",
])
async def test_no_open_redirect(anon_client, keycloak, make_user, target):
    assert safe_next(target) == "/dashboard"
    user = await make_user("client")
    _, query = await start(anon_client, next=target)
    assert (await finish(anon_client, keycloak, query, user.id, "client")).headers["location"] == "/dashboard"


async def test_login_start_is_rate_limited(anon_client):
    codes = [(await anon_client.get("/api/v1/auth/login")).status_code for _ in range(31)]
    assert codes == [302] * 30 + [429]


async def test_login_throttle_for_nginx(anon_client, new_client, db):
    codes = [(await anon_client.get("/api/internal/login-throttle")).status_code for _ in range(12)]
    assert codes == [204] * 10 + [403] * 2
    blocked = await anon_client.get("/api/internal/login-throttle")
    assert 1 <= int(blocked.headers["retry-after"]) <= 300  # Nginx passes it on
    assert (await new_client(ip="10.0.0.9").get("/api/internal/login-throttle")).status_code == 204
    entries = list(await db.scalars(select(AuditLog).where(AuditLog.action == "security.login_throttled")))
    assert len(entries) == 1  # once per window, not per attempt


def test_client_secret_is_sent_only_internally():
    assert "secret" not in oidc.authorization_url(state="s", nonce="n", verifier="v", register=False)
