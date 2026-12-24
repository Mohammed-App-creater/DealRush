from uuid import uuid4

import pytest
from sqlalchemy import update

from app.models import Project, ProjectStatus, Skill
from tests import marketplace
from tests.marketplace import API, answer, new_project, new_proposal, notification_types, offer, ok, project_body, refused

market = marketplace.market


async def titles(who, query: str) -> list[str]:
    return [p["title"] for p in (await ok(await who.get(f"{API}/projects?{query}")))["items"]]


async def test_create_edit_publish_cancel(market, anon_client, db):
    skill = Skill(name="React", slug="react")
    db.add(skill)
    await db.commit()
    draft = await new_project(market.client, status="draft", skill_ids=[str(skill.id)])
    url = f"{API}/projects/{draft['id']}"
    assert draft["status"] == "draft" and draft["is_owner"] and draft["skills"][0]["slug"] == "react"
    assert draft["budget_min"] == 1000 and draft["client"]["id"] == str(market.client_user.id)

    edited = await ok(await market.client.patch(url, json={"title": "A better title", "budget_max": 5000, "skill_ids": []}))
    assert (edited["title"], edited["budget_max"], edited["skills"]) == ("A better title", 5000, [])
    refused(await market.client.patch(url, json={"budget_max": 10}), 400, "invalid_budget")
    refused(await market.client.patch(url, json={"title": None}), 422)

    refused(await anon_client.get(url), 404)
    assert (await ok(await market.client.post(f"{url}/publish")))["status"] == "open"
    refused(await market.client.post(f"{url}/publish"), 409, "project_not_draft")
    assert (await ok(await anon_client.get(url)))["is_owner"] is False

    assert (await ok(await market.client.post(f"{url}/cancel")))["status"] == "cancelled"
    refused(await market.client.post(f"{url}/cancel"), 409)
    refused(await market.client.patch(url, json={"title": "Too late now"}), 409, "project_not_editable")
    refused(await anon_client.get(url), 404)


@pytest.mark.parametrize("bad", [
    {"budget_min": 500, "budget_max": 100}, {"budget_min": -5}, {"deadline": "2020-01-01"}, {"title": "abc"},
    {"category": "nope"}, {"status": "completed"}, {"client_id": str(uuid4())}, {"summary": "null \u0000 byte in here"},
])
async def test_invalid_projects_are_refused(market, bad):
    refused(await market.client.post(f"{API}/projects", json=project_body(**bad)), 422, "validation_error")


async def test_unknown_skill(market):
    refused(await market.client.post(f"{API}/projects", json=project_body(skill_ids=[str(uuid4())])), 400, "unknown_skill")


async def test_roles_and_ownership_on_writes(market, anon_client, make_user, client_for):
    project = await new_project(market.client)
    draft = await new_project(market.client, status="draft")
    other = client_for(await make_user("client"))
    admin = client_for(await make_user("admin"))
    for who in (market.freelancer, admin):
        refused(await who.post(f"{API}/projects", json=project_body()), 403)
    refused(await anon_client.post(f"{API}/projects", json=project_body()), 401)
    refused(await market.freelancer.get(f"{API}/projects/mine"), 403)
    for action in ("publish", "cancel"):
        refused(await market.freelancer.post(f"{API}/projects/{project['id']}/{action}"), 403)
        refused(await other.post(f"{API}/projects/{draft['id']}/{action}"), 404)
    refused(await other.patch(f"{API}/projects/{project['id']}", json={"title": "Taken over"}), 404)
    # Another client's draft does not exist as far as anybody but the owner and an administrator can tell.
    for who in (other, market.freelancer, anon_client):
        refused(await who.get(f"{API}/projects/{draft['id']}"), 404)
    assert (await ok(await admin.get(f"{API}/projects/{draft['id']}")))["is_owner"] is False
    assert (await ok(await other.get(f"{API}/projects/mine")))["total"] == 0
    assert (await ok(await market.client.get(f"{API}/projects/mine?status=draft")))["total"] == 1


async def test_search_filters_sort_and_pages(market, anon_client, db):
    react, python = Skill(name="React", slug="react"), Skill(name="Python", slug="python")
    db.add_all([react, python])
    await db.commit()
    await new_project(market.client, title="Shop 100% online", budget_min=100, budget_max=500, skill_ids=[str(react.id)])
    await new_project(market.client, title="Forecast model", category="data_ai", budget_min=800, budget_max=2000,
                      skill_ids=[str(python.id)])
    await new_project(market.client, title="Mobile checkout", category="mobile_apps", budget_min=3000, budget_max=9000)
    await new_project(market.client, title="Hidden draft", status="draft")

    assert await titles(anon_client, "") == ["Mobile checkout", "Forecast model", "Shop 100% online"]
    assert await titles(anon_client, "sort=budget_high") == ["Mobile checkout", "Forecast model", "Shop 100% online"]
    assert await titles(anon_client, "sort=budget_low") == ["Shop 100% online", "Forecast model", "Mobile checkout"]
    assert await titles(anon_client, "category=data_ai") == ["Forecast model"]
    assert await titles(anon_client, "budget_min=1500&budget_max=2500") == ["Forecast model"]
    assert await titles(anon_client, "skills=react,python") == ["Forecast model", "Shop 100% online"]
    assert await titles(anon_client, "q=FORECAST") == ["Forecast model"]
    assert await titles(anon_client, "q=draft") == []
    # Wildcards are literal: "%" is in one title only, "_" in none.
    assert await titles(anon_client, "q=%25") == ["Shop 100% online"]
    assert await titles(anon_client, "q=_") == []
    page = await ok(await anon_client.get(f"{API}/projects?page=2&page_size=2"))
    assert (page["total"], page["page"], page["page_size"], len(page["items"])) == (3, 2, 2, 1)
    refused(await anon_client.get(f"{API}/projects?page_size=51"), 422)
    refused(await anon_client.get(f"{API}/projects?sort=random"), 422)


async def test_terms_freeze_once_there_are_proposals(market):
    project = await new_project(market.client)
    url = f"{API}/projects/{project['id']}"
    await new_proposal(market.freelancer, project["id"])
    for change in ({"budget_max": 9000}, {"budget_min": 1}, {"category": "data_ai"}):
        refused(await market.client.patch(url, json=change), 409, "project_terms_frozen")
    # A form that sends the same values back is fine, and so are other fields.
    same = {"budget_min": 1000, "budget_max": 3000, "category": "web_development", "title": "Clearer title"}
    assert (await ok(await market.client.patch(url, json=same)))["title"] == "Clearer title"


async def test_cancel_closes_negotiations_and_proposals(market):
    room = await market.room()
    pending = await offer(market.client, room["id"])
    await ok(await market.client.post(f"{API}/projects/{room['project']['id']}/cancel"))
    detail = await ok(await market.freelancer.get(f"{API}/negotiations/{room['id']}"))
    assert detail["status"] == "cancelled" and detail["offers"][0]["status"] == "superseded"
    assert (await ok(await market.freelancer.get(f"{API}/proposals/{room['proposal_id']}")))["status"] == "rejected"
    refused(await answer(market.freelancer, pending), 409)
    assert "proposal_rejected" in await notification_types(market.freelancer)


async def test_list_is_cached_and_invalidated(market, anon_client, db):
    project = await new_project(market.client)
    assert await titles(anon_client, "") == [project["title"]]
    # Changed behind the application's back: a cache hit still shows the old title.
    await db.execute(update(Project).values(title="Changed in the database"))
    await db.commit()
    assert await titles(anon_client, "") == [project["title"]]
    detail = f"{API}/projects/{project['id']}"
    await ok(await market.client.patch(detail, json={"summary": "Another summary of the work."}))
    assert await titles(anon_client, "") == ["Changed in the database"]


async def test_proposal_count_and_status_never_stale(market, anon_client):
    project = await new_project(market.client)
    detail, stats = f"{API}/projects/{project['id']}", f"{API}/stats"

    async def seen():
        listed = (await ok(await anon_client.get(f"{API}/projects")))["items"]
        featured = await ok(await anon_client.get(f"{API}/projects/featured"))
        return listed[0]["proposal_count"], featured[0]["proposal_count"], (await ok(await anon_client.get(detail)))["proposal_count"]

    assert await seen() == (0, 0, 0)
    assert (await ok(await anon_client.get(stats)))["open_projects"] == 1
    proposal = await new_proposal(market.freelancer, project["id"])
    assert await seen() == (1, 1, 1)
    await ok(await market.freelancer.post(f"{API}/proposals/{proposal['id']}/withdraw"))
    assert await seen() == (0, 0, 0)
    await ok(await market.client.post(f"{detail}/cancel"))
    assert await ok(await anon_client.get(f"{API}/projects/featured")) == []
    assert (await ok(await anon_client.get(stats)))["open_projects"] == 0


async def test_cached_detail_never_leaks_viewer_fields(market, anon_client):
    project = await new_project(market.client)
    url = f"{API}/projects/{project['id']}"
    proposal = await new_proposal(market.freelancer, project["id"])
    assert (await ok(await market.freelancer.get(url)))["my_proposal_id"] == proposal["id"]
    assert (await ok(await market.client.get(url)))["is_owner"] is True
    anonymous = await ok(await anon_client.get(url))
    assert (anonymous["is_owner"], anonymous["my_proposal_id"], anonymous["contract_id"]) == (False, None, None)


async def test_project_with_contract_is_visible_to_its_people_only(market, anon_client, make_user, client_for):
    contract = await market.contract()
    url = f"{API}/projects/{contract['project']['id']}"
    for party in (market.client, market.freelancer):
        assert (await ok(await party.get(url)))["contract_id"] == contract["id"]
    refused(await anon_client.get(url), 404)
    refused(await client_for(await make_user("freelancer")).get(url), 404)
    refused(await market.client.post(f"{url}/cancel"), 409, "project_not_cancellable")


async def test_stats(market, anon_client):
    await market.contract(amount=1500)
    await new_project(market.client, category="data_ai")
    stats = await ok(await anon_client.get(f"{API}/stats"))
    assert (stats["open_projects"], stats["freelancers"], stats["value_negotiated"]) == (1, 1, 1500)
    assert len(stats["categories"]) == 6 and {"category": "data_ai", "open_projects": 1} in stats["categories"]


async def test_report(market, anon_client):
    project = await new_project(market.client)
    url, body = f"{API}/projects/{project['id']}/report", {"reason": "This looks like a copied listing."}
    refused(await anon_client.post(url, json=body), 401)
    refused(await market.client.post(url, json=body), 403)
    assert (await ok(await market.freelancer.post(url, json=body), 201))["status"] == "open"
    refused(await market.freelancer.post(url, json=body), 409, "already_reported")


async def test_removed_project_blocks_the_negotiation(market, db):
    room = await market.room()
    final = await offer(market.client, room["id"])
    await db.execute(update(Project).values(status=ProjectStatus.removed))
    await db.commit()
    refused(await answer(market.freelancer, final), 409, "project_not_open")
    refused(await market.client.post(f"{API}/proposals/{room['proposal_id']}/invite"), 409)
