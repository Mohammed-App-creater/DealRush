from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import func, select, update

from app import seed
from app.models import Base, Contract, ContractStatus, Negotiation, NegotiationStatus, Offer, OfferStatus, Proposal
from app.services import scheduler
from tests import marketplace
from tests.marketplace import API, new_project, new_proposal, ok, refused

market = marketplace.market


async def test_client_numbers(market, db):
    await market.contract(amount=1500)
    await db.execute(update(Contract).values(status=ContractStatus.completed, completed_at=datetime.now(UTC)))
    project = await new_project(market.client)
    await new_proposal(market.freelancer, project["id"], price=1700)
    await db.execute(update(Proposal).where(Proposal.price == 2500).values(created_at=datetime.now(UTC) - timedelta(days=2)))
    await db.commit()
    data = await ok(await market.client.get(f"{API}/dashboard/client"))
    assert (data["total_projects"], data["total_proposals"], data["completed_contracts"], data["total_spent"]) == (2, 2, 1, 1500)
    assert [p["value"] for p in data["proposals_by_day"]] == [0, 0, 0, 0, 1, 0, 1]
    assert {p["avg_price"] for p in data["project_performance"]} == {1700, 2500}
    assert data["recent_projects"][0]["proposal_count"] == 1 and data["recent_activity"]


async def test_freelancer_numbers(market, db):
    room = await market.room()
    await ok(await market.client.post(f"{API}/negotiations/{room['id']}/messages", json={"body": "from the client"}), 201)
    await ok(await market.freelancer.post(f"{API}/negotiations/{room['id']}/messages", json={"body": "my own"}), 201)
    await market.contract(amount=1500)
    await db.execute(update(Contract).values(status=ContractStatus.completed, completed_at=datetime.now(UTC)))
    await db.commit()
    data = await ok(await market.freelancer.get(f"{API}/dashboard/freelancer"))
    assert (data["available_projects"], data["submitted_proposals"], data["pending_negotiations"]) == (1, 2, 1)
    assert (data["completed_projects"], data["total_earnings"]) == (1, 1500)
    assert [p["value"] for p in data["earnings_by_month"]] == [0, 0, 0, 0, 0, 1500]
    assert [m["message"]["body"] for m in data["recent_messages"]] == ["from the client"]
    refused(await market.freelancer.get(f"{API}/dashboard/client"), 403)
    refused(await market.client.get(f"{API}/dashboard/freelancer"), 403)


@pytest.fixture
async def seeded(db, client_for):
    await seed.seed(db, datetime.now(UTC))
    await db.commit()
    from app.models import User

    return {key: client_for(await db.get(User, seed.user_id(key))) for key in ("maya", "liam", "rosa")}


async def test_demo_dashboards_look_alive(seeded):
    client = await ok(await seeded["maya"].get(f"{API}/dashboard/client"))
    freelancer = await ok(await seeded["liam"].get(f"{API}/dashboard/freelancer"))
    for data in (client, freelancer):
        assert all(data.values()), [k for k, v in data.items() if not v]
    assert all(p["value"] > 0 for p in freelancer["earnings_by_month"])
    assert sum(p["value"] > 0 for p in client["proposals_by_day"]) >= 4
    shared = [n for n in (await ok(await seeded["maya"].get(f"{API}/negotiations?status=active")))["items"]
              if n["freelancer"]["id"] == str(seed.user_id("liam"))]
    assert shared and shared[0]["latest_offer"]["status"] == "pending"


async def test_seed_twice_adds_nothing_and_revives_expired_rooms(seeded, db, redis):
    async def counts() -> dict:
        return {t.name: await db.scalar(select(func.count()).select_from(t)) for t in Base.metadata.sorted_tables}

    await db.execute(update(Negotiation).values(expires_at=datetime.now(UTC) - timedelta(hours=1)))
    await db.commit()
    assert await scheduler.expire_negotiations(db, redis) == len(seed.ROOMS)
    before = await counts()
    await seed.seed(db, datetime.now(UTC) + timedelta(days=1))
    await db.commit()
    assert await counts() == before
    active = Negotiation.status == NegotiationStatus.active
    far = Negotiation.expires_at > datetime.now(UTC) + timedelta(days=5)
    assert await db.scalar(select(func.count()).where(active, far)) == len(seed.ROOMS)
    assert await db.scalar(select(func.count()).where(Offer.status == OfferStatus.pending)) == len(seed.ROOMS)
