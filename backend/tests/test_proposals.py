import asyncio

import pytest
from sqlalchemy import func, select

from app.models import Proposal
from tests import marketplace
from tests.marketplace import API, invite, new_project, new_proposal, notification_types, ok, proposal_body, refused

market = marketplace.market


async def test_submit_and_notify(market):
    project = await new_project(market.client)
    proposal = await new_proposal(market.freelancer, project["id"], price=1234.56)
    assert proposal["price"] == 1234.56 and proposal["status"] == "submitted" and proposal["negotiation_id"] is None
    assert proposal["freelancer"]["headline"] == "Test freelancer" and proposal["project"]["id"] == project["id"]
    assert await notification_types(market.client) == ["new_proposal"]
    again = await market.freelancer.post(f"{API}/projects/{project['id']}/proposals", json=proposal_body())
    refused(again, 409, "already_proposed")


@pytest.mark.parametrize("bad", [
    {"price": 0}, {"price": 10.999}, {"delivery_days": 0}, {"delivery_days": 366}, {"cover_letter": "short"}, {"status": "accepted"},
])
async def test_invalid_proposals(market, bad):
    project = await new_project(market.client)
    url = f"{API}/projects/{project['id']}/proposals"
    refused(await market.freelancer.post(url, json=proposal_body(**bad)), 422)


async def test_simultaneous_submissions_store_one(market, db):
    project = await new_project(market.client)
    url = f"{API}/projects/{project['id']}/proposals"
    results = await asyncio.gather(*(market.freelancer.post(url, json=proposal_body()) for _ in range(5)))
    assert sorted(r.status_code for r in results) == [201, 409, 409, 409, 409]
    assert await db.scalar(select(func.count()).select_from(Proposal)) == 1


async def test_only_open_projects_take_proposals(market):
    draft = await new_project(market.client, status="draft")
    refused(await market.freelancer.post(f"{API}/projects/{draft['id']}/proposals", json=proposal_body()), 404)
    project = await new_project(market.client)
    await ok(await market.client.post(f"{API}/projects/{project['id']}/cancel"))
    refused(await market.freelancer.post(f"{API}/projects/{project['id']}/proposals", json=proposal_body()), 404)


async def test_privacy_between_users(market, anon_client, make_user, client_for):
    project = await new_project(market.client)
    proposal = await new_proposal(market.freelancer, project["id"])
    rival, other_client = client_for(await make_user("freelancer")), client_for(await make_user("client"))
    admin = client_for(await make_user("admin"))
    one, listing = f"{API}/proposals/{proposal['id']}", f"{API}/projects/{project['id']}/proposals"
    for who in (rival, other_client):
        refused(await who.get(one), 404)
    refused(await anon_client.get(one), 401)
    refused(await other_client.get(listing), 404)
    for who in (rival, market.freelancer):
        refused(await who.get(listing), 403)
    for who in (market.client, admin):
        assert (await ok(await who.get(one)))["id"] == proposal["id"]
        assert (await ok(await who.get(listing)))["total"] == 1
    assert (await ok(await rival.get(f"{API}/proposals/mine")))["total"] == 0
    refused(await rival.patch(one, json={"price": 1}), 404)
    refused(await rival.post(f"{one}/withdraw"), 404)


async def test_roles_on_writes(market, make_user, client_for):
    project = await new_project(market.client)
    proposal = await new_proposal(market.freelancer, project["id"])
    other, admin = client_for(await make_user("client")), client_for(await make_user("admin"))
    for who in (market.client, admin):
        refused(await who.post(f"{API}/projects/{project['id']}/proposals", json=proposal_body()), 403)
        refused(await who.post(f"{API}/proposals/{proposal['id']}/withdraw"), 403)
    for action in ("reject", "invite", "accept"):
        url = f"{API}/proposals/{proposal['id']}/{action}"
        for who in (market.freelancer, admin):
            refused(await who.post(url), 403)
        refused(await other.post(url), 404)


async def test_edit_withdraw_reject_only_while_submitted(market, make_user, client_for):
    project = await new_project(market.client)
    proposal = await new_proposal(market.freelancer, project["id"])
    url = f"{API}/proposals/{proposal['id']}"
    assert (await ok(await market.freelancer.patch(url, json={"price": 2100})))["price"] == 2100
    room = await invite(market.client, proposal["id"])
    current = await ok(await market.freelancer.get(url))
    assert (current["status"], current["negotiation_id"]) == ("negotiating", room["id"])
    refused(await market.freelancer.patch(url, json={"price": 1}), 409)
    refused(await market.freelancer.post(f"{url}/withdraw"), 409)
    refused(await market.client.post(f"{url}/reject"), 409)

    second = client_for(await make_user("freelancer"))
    declined = await new_proposal(second, project["id"])
    assert (await ok(await market.client.post(f"{API}/proposals/{declined['id']}/reject")))["status"] == "rejected"
    assert await notification_types(second) == ["proposal_rejected"]
    refused(await market.client.post(f"{API}/proposals/{declined['id']}/invite"), 409, "proposal_not_submitted")


async def test_sorting(market, make_user, client_for):
    project = await new_project(market.client)
    for price, days in ((900, 30), (700, 40), (800, 10)):
        await new_proposal(client_for(await make_user("freelancer")), project["id"], price=price, delivery_days=days)
    for sort, expected in (("newest", [800, 700, 900]), ("price", [700, 800, 900]), ("delivery", [800, 900, 700])):
        page = await ok(await market.client.get(f"{API}/projects/{project['id']}/proposals?sort={sort}"))
        assert [p["price"] for p in page["items"]] == expected


async def test_rate_limit(market):
    projects = [await new_project(market.client) for _ in range(11)]
    for project in projects[:10]:
        await new_proposal(market.freelancer, project["id"])
    blocked = await market.freelancer.post(f"{API}/projects/{projects[10]['id']}/proposals", json=proposal_body())
    refused(blocked, 429, "rate_limited")
    assert int(blocked.headers["Retry-After"]) > 0
