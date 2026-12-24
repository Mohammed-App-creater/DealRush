import asyncio
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import update

from app.models import Contract
from app.services import scheduler
from app.services.contracts import build_milestones
from tests import marketplace
from tests.marketplace import API, notification_types, ok, refused

market = marketplace.market


@pytest.mark.parametrize("amount", ["1.00", "1.01", "99.99", "1000.00", "3333.33", "9999999.99"])
def test_milestones_always_add_up(amount):
    milestones = build_milestones(Decimal(amount), datetime.now(UTC), 7)
    assert sum(m.amount for m in milestones) == Decimal(amount)
    assert all(m.amount > 0 for m in milestones)


async def test_delivery_from_first_milestone_to_completion(market, anon_client):
    contract = await market.contract()
    url = f"{API}/contracts/{contract['id']}"
    first, *rest = [f"{url}/milestones/{m['id']}" for m in contract["milestones"]]

    refused(await market.client.post(f"{first}/approve"), 409)
    submitted = await ok(await market.freelancer.post(f"{first}/submit"))
    assert submitted["milestones"][0]["status"] == "submitted" and submitted["milestones"][0]["submitted_at"]
    refused(await market.freelancer.post(f"{first}/submit"), 409)
    returned = await ok(await market.client.post(f"{first}/request-changes"))
    assert returned["milestones"][0]["status"] == "pending" and returned["milestones"][0]["submitted_at"] is None
    refused(await market.freelancer.post(f"{url}/submit"), 409, "milestones_not_approved")
    refused(await market.client.post(f"{url}/complete"), 409, "contract_not_submitted")

    for milestone in (first, *rest):
        await ok(await market.freelancer.post(f"{milestone}/submit"))
        await ok(await market.client.post(f"{milestone}/approve"))
    assert (await ok(await market.freelancer.post(f"{url}/submit")))["status"] == "submitted"
    assert (await ok(await market.client.post(f"{url}/request-changes")))["status"] == "active"
    await ok(await market.freelancer.post(f"{url}/submit"))

    before = await ok(await anon_client.get(f"{API}/stats"))
    results = await asyncio.gather(*(market.client.post(f"{url}/complete") for _ in range(3)))
    assert sorted(r.status_code for r in results) == [200, 409, 409]
    done = await ok(await market.client.get(url))
    assert done["status"] == "completed" and done["completed_at"]
    project = await ok(await market.client.get(f"{API}/projects/{contract['project']['id']}"))
    assert project["status"] == "completed"
    after = await ok(await anon_client.get(f"{API}/stats"))
    assert (before["contracts_completed"], after["contracts_completed"]) == (0, 1)
    assert (await notification_types(market.freelancer)).count("contract_update") == 6
    refused(await market.freelancer.post(f"{first}/submit"), 409, "contract_not_active")


async def test_roles_and_ownership(market, make_user, client_for, anon_client):
    contract = await market.contract()
    url = f"{API}/contracts/{contract['id']}"
    milestone = f"{url}/milestones/{contract['milestones'][0]['id']}"
    for path in (f"{milestone}/submit", f"{url}/submit"):
        refused(await market.client.post(path), 403)
        refused(await client_for(await make_user("freelancer")).post(path), 404)
    for path in (f"{milestone}/approve", f"{milestone}/request-changes", f"{url}/complete", f"{url}/request-changes"):
        refused(await market.freelancer.post(path), 403)
        refused(await client_for(await make_user("client")).post(path), 404)
    refused(await anon_client.get(url), 401)
    for role in ("client", "freelancer"):
        outsider = client_for(await make_user(role))
        refused(await outsider.get(url), 404)
        assert (await ok(await outsider.get(f"{API}/contracts")))["total"] == 0
    admin = client_for(await make_user("admin"))
    assert (await ok(await admin.get(url)))["id"] == contract["id"]
    refused(await admin.post(f"{url}/complete"), 403)
    other = await market.contract()
    foreign = f"{url}/milestones/{other['milestones'][0]['id']}/submit"
    refused(await market.freelancer.post(foreign), 404)


async def test_list_filter(market):
    contract = await market.contract()
    page = await ok(await market.client.get(f"{API}/contracts?status=active"))
    assert [c["id"] for c in page["items"]] == [contract["id"]] and len(page["items"][0]["milestones"]) == 3
    assert (await ok(await market.client.get(f"{API}/contracts?status=completed")))["total"] == 0


async def test_deadline_notice_is_sent_once(market, db):
    await market.contract()
    assert await scheduler.notify_deadlines(db) == 0  # ten days left
    await db.execute(update(Contract).values(deadline=datetime.now(UTC) + timedelta(hours=47)))
    await db.commit()
    assert await scheduler.notify_deadlines(db) == 1
    assert await scheduler.notify_deadlines(db) == 0
    for party in (market.client, market.freelancer):
        assert (await notification_types(party)).count("deadline_approaching") == 1
