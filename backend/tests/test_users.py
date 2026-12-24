"""Onboarding, profiles, public freelancer pages and their cache."""
import asyncio
import json

import pytest
from sqlalchemy import select, update

from app.core import sessions
from app.models import AuditLog, FreelancerProfile, Skill, User, UserStatus

PROFILE = {
    "headline": "Backend engineer", "bio": "I build APIs.", "hourly_rate": 85.5, "location": "Oslo",
    "portfolio_url": "https://example.com/me", "skill_ids": [],
}


@pytest.fixture
async def skill(db):
    skill = Skill(name="FastAPI", slug="fastapi")
    db.add(skill)
    await db.commit()
    return skill


async def test_onboarding(session_client_for, make_user, keycloak, db):
    user = await make_user(None)
    client = await session_client_for(user)
    blocked = await client.get("/api/v1/me/freelancer-profile")
    assert (blocked.status_code, blocked.json()["error"]["code"]) == (403, "onboarding_required")

    response = await client.post("/api/v1/me/onboarding", json={"role": "freelancer", "display_name": "  Ada Moss "})
    assert response.status_code == 200
    assert (response.json()["role"], response.json()["display_name"]) == ("freelancer", "Ada Moss")
    assert keycloak.roles[str(user.id)] == {"freelancer"}
    # The session token was refreshed, so the new role works without signing in again.
    assert (await client.get("/api/v1/me/freelancer-profile")).status_code == 200
    assert await db.scalar(select(AuditLog).where(AuditLog.action == "user.role_assigned"))

    again = await client.post("/api/v1/me/onboarding", json={"role": "client", "display_name": "Ada Moss"})
    assert (again.status_code, again.json()["error"]["code"]) == (409, "already_onboarded")
    assert keycloak.roles[str(user.id)] == {"freelancer"}


@pytest.mark.parametrize("body", [
    {"role": "admin", "display_name": "Eve"}, {"role": "client", "display_name": "Eve", "status": "active"},
    {"role": "client", "display_name": " "}, {"role": "client"},
])
async def test_onboarding_refuses(session_client_for, make_user, keycloak, body):
    client = await session_client_for(await make_user(None))
    assert (await client.post("/api/v1/me/onboarding", json=body)).status_code == 422
    assert not keycloak.roles


async def test_parallel_onboarding_assigns_one_role(session_client_for, make_user, keycloak):
    user = await make_user(None)
    client = await session_client_for(user)
    responses = await asyncio.gather(*(
        client.post("/api/v1/me/onboarding", json={"role": role, "display_name": "Ada"}) for role in ("client", "freelancer")))
    assert sorted(r.status_code for r in responses) == [200, 409]
    assert len(keycloak.roles[str(user.id)]) == 1


async def test_onboarding_can_be_retried_after_a_keycloak_failure(client_for, make_user, keycloak):
    user = await make_user(None)
    client = client_for(user)
    await client.get("/api/v1/me")
    keycloak.down = True
    body = {"role": "client", "display_name": "Ada"}
    assert (await client.post("/api/v1/me/onboarding", json=body)).status_code == 503
    keycloak.down = False
    keycloak.roles[str(user.id)] = {"freelancer", "offline_access"}  # left behind by a half-finished attempt
    assert (await client.post("/api/v1/me/onboarding", json=body)).status_code == 200
    assert keycloak.roles[str(user.id)] == {"client", "offline_access"}


async def test_other_open_session_picks_up_the_new_role(session_client_for, make_user):
    user = await make_user(None)
    phone, laptop = await session_client_for(user), await session_client_for(user)
    await laptop.post("/api/v1/me/onboarding", json={"role": "client", "display_name": "Ada"})
    assert (await phone.get("/api/v1/me/client-profile")).status_code == 200


async def test_freelancer_profile_round_trip(client_for, make_user, skill):
    user = await make_user("freelancer")
    client = client_for(user)
    response = await client.put("/api/v1/me/freelancer-profile", json=PROFILE | {"skill_ids": [str(skill.id)]})
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"user", "headline", "bio", "hourly_rate", "location", "portfolio_url", "skills", "completed_contracts",
                         "member_since"}
    assert body["hourly_rate"] == 85.5
    assert body["skills"] == [{"id": str(skill.id), "name": "FastAPI", "slug": "fastapi"}]
    assert (await client.get("/api/v1/me/freelancer-profile")).json() == body


async def test_client_profile_round_trip(client_for, make_user):
    client = client_for(await make_user("client"))
    sent = {"company_name": "Northwind", "bio": "Shop", "location": "", "website": "http://example.com/"}
    body = (await client.put("/api/v1/me/client-profile", json=sent)).json()
    assert (body["company_name"], body["location"], body["website"]) == ("Northwind", None, "http://example.com/")


@pytest.mark.parametrize(("field", "value"), [
    ("portfolio_url", "javascript:alert(1)"), ("portfolio_url", "data:text/html,x"), ("portfolio_url", "ftp://example.com"),
    ("portfolio_url", "https://user:pw@example.com"), ("hourly_rate", -1), ("hourly_rate", 1e9), ("headline", "x" * 161),
    ("bio", "x" * 5001), ("bio", "nul\x00byte"), ("user_id", "00000000-0000-4000-8000-000000000001"),
])
async def test_profile_validation(client_for, make_user, field, value):
    response = await client_for(await make_user("freelancer")).put("/api/v1/me/freelancer-profile", json=PROFILE | {field: value})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"
    assert field in response.json()["error"]["fields"]


async def test_unknown_skill(client_for, make_user):
    body = PROFILE | {"skill_ids": ["00000000-0000-4000-8000-00000000beef"]}
    response = await client_for(await make_user("freelancer")).put("/api/v1/me/freelancer-profile", json=body)
    assert (response.status_code, response.json()["error"]["code"]) == (400, "unknown_skill")


async def test_profiles_belong_to_the_caller(client_for, make_user, db):
    """There is no id to tamper with on writes, and no write route on the public page."""
    victim, attacker = await make_user("freelancer"), await make_user("freelancer")
    client = client_for(attacker)
    await client.put("/api/v1/me/freelancer-profile", json=PROFILE | {"headline": "Mine"})
    assert (await client.put(f"/api/v1/freelancers/{victim.id}", json=PROFILE)).status_code == 405
    rows = dict((await db.execute(select(FreelancerProfile.user_id, FreelancerProfile.headline))).all())
    assert rows == {victim.id: "Test freelancer", attacker.id: "Mine"}


async def test_public_page_shows_no_private_data(anon_client, make_user):
    freelancer, client = await make_user("freelancer"), await make_user("client")
    response = await anon_client.get(f"/api/v1/freelancers/{freelancer.id}")
    assert response.status_code == 200
    assert freelancer.email not in response.text
    assert (await anon_client.get(f"/api/v1/freelancers/{client.id}")).status_code == 404


async def test_freelancer_search(anon_client, client_for, make_user, skill):
    a = await make_user("freelancer", display_name="Ada Moss")
    await make_user("freelancer", display_name="100% Bob")
    await make_user("freelancer", display_name="Gone", status=UserStatus.suspended)
    await client_for(a).put("/api/v1/me/freelancer-profile", json=PROFILE | {"skill_ids": [str(skill.id)]})

    async def names(**params):
        body = (await anon_client.get("/api/v1/freelancers", params=params)).json()
        assert body["total"] == len(body["items"])
        return {i["user"]["display_name"] for i in body["items"]}

    assert await names() == {"Ada Moss", "100% Bob"}
    assert await names(q="ada") == {"Ada Moss"}
    assert await names(q="%") == {"100% Bob"}  # a literal, not a wildcard
    assert await names(skill="fastapi") == {"Ada Moss"}


async def test_freelancer_page_is_cached_and_invalidated(anon_client, client_for, make_user, db):
    user = await make_user("freelancer")
    url = f"/api/v1/freelancers/{user.id}"

    async def headline():
        return (await anon_client.get(url)).json()["headline"]

    assert await headline() == "Test freelancer"
    # Changed behind the API's back: still the cached answer, so the cache is really used.
    await db.execute(update(FreelancerProfile).values(headline="Direct edit"))
    await db.commit()
    assert await headline() == "Test freelancer"
    await client_for(user).put("/api/v1/me/freelancer-profile", json=PROFILE)
    assert await headline() == "Backend engineer"
    await client_for(user).patch("/api/v1/me", json={"display_name": "Renamed"})
    assert (await anon_client.get(url)).json()["user"]["display_name"] == "Renamed"


async def test_skills_are_cached_with_a_ttl(anon_client, redis, skill):
    assert [s["slug"] for s in (await anon_client.get("/api/v1/skills")).json()] == ["fastapi"]
    key = (await redis.keys("cache:skills:*"))[0]
    assert json.loads(await redis.get(key))[0]["slug"] == "fastapi"
    assert 0 < await redis.ttl(key) <= 3600


async def test_update_me_cannot_touch_role_or_email(client_for, make_user, db):
    user = await make_user("client")
    for body in ({"role": "admin"}, {"email": "x@example.com"}, {"status": "suspended"}):
        assert (await client_for(user).patch("/api/v1/me", json=body)).status_code == 422
    assert (await db.scalar(select(User.role).where(User.id == user.id))) == "client"


async def test_session_survives_in_redis_only_as_long_as_configured(session_client_for, make_user, redis):
    await session_client_for(await make_user("client"))
    assert 0 < await redis.ttl((await redis.keys("session:*"))[0]) <= 8 * 3600
    assert sessions.COOKIE.startswith("__Host-")
