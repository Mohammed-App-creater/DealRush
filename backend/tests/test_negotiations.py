import asyncio
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select, update

from app.core.db import SessionLocal
from app.models import Contract, Milestone, Negotiation, Offer, OfferStatus, Project, Proposal
from app.schemas.negotiations import OfferCreate
from app.services import negotiations, scheduler
from tests import marketplace
from tests.marketplace import API, answer, invite, new_project, new_proposal, notification_types, offer, ok, refused

market = marketplace.market


async def count(db, model) -> int:
    return await db.scalar(select(func.count()).select_from(model))


async def overdue(db) -> None:
    await db.execute(update(Negotiation).values(expires_at=datetime.now(UTC) - timedelta(seconds=1)))
    await db.commit()


async def test_full_workflow_from_invite_to_contract(market, make_user, client_for, anon_client):
    project = await new_project(market.client)
    proposal = await new_proposal(market.freelancer, project["id"], price=2500, delivery_days=20)
    rival = client_for(await make_user("freelancer"))
    rival_proposal = await new_proposal(rival, project["id"])
    rival_room = await invite(market.client, rival_proposal["id"])
    third = client_for(await make_user("freelancer"))
    third_proposal = await new_proposal(third, project["id"])

    room = await invite(market.client, proposal["id"])
    assert (room["status"], room["proposed_price"], room["budget_max"], room["offers"]) == ("active", 2500, 3000, [])
    left = datetime.fromisoformat(room["expires_at"]) - datetime.now(UTC)
    assert timedelta(hours=47) < left <= timedelta(hours=48)

    url = f"{API}/negotiations/{room['id']}"
    message = await ok(await market.client.post(f"{url}/messages", json={"body": " Can you start Monday? "}), 201)
    assert message["body"] == "Can you start Monday?" and message["sender"]["id"] == str(market.client_user.id)
    first = await offer(market.client, room["id"], amount=2000, is_final=False)
    assert first["client_accepted_at"] and first["freelancer_accepted_at"] is None
    final = await offer(market.freelancer, room["id"], amount=2200.01, delivery_days=10)

    agreed = await ok(await answer(market.client, final))
    assert agreed["status"] == "agreed" and agreed["contract_id"]
    assert [o["status"] for o in agreed["offers"]] == ["superseded", "accepted"]
    assert agreed["offers"][1]["client_accepted_at"] and agreed["offers"][1]["freelancer_accepted_at"]

    contract = await ok(await market.freelancer.get(f"{API}/contracts/{agreed['contract_id']}"))
    assert (contract["agreed_price"], contract["delivery_days"], contract["status"]) == (2200.01, 10, "active")
    assert [m["amount"] for m in contract["milestones"]] == [660, 880, 660.01]
    assert contract["milestones"][-1]["due_date"] == contract["deadline"]

    assert (await ok(await market.client.get(f"{API}/projects/{project['id']}")))["status"] == "in_progress"
    assert (await ok(await market.freelancer.get(f"{API}/proposals/{proposal['id']}")))["status"] == "accepted"
    for who, lost in ((rival, rival_proposal), (third, third_proposal)):
        assert (await ok(await who.get(f"{API}/proposals/{lost['id']}")))["status"] == "rejected"
        assert "proposal_rejected" in await notification_types(who)
    assert (await ok(await rival.get(f"{API}/negotiations/{rival_room['id']}")))["status"] == "cancelled"
    for party in (market.client, market.freelancer):
        assert "contract_created" in await notification_types(party)
    assert (await ok(await anon_client.get(f"{API}/projects")))["total"] == 0


async def test_only_the_other_party_accepts_and_only_final_offers(market):
    room = await market.room()
    own = await offer(market.client, room["id"])
    refused(await answer(market.client, own), 403, "own_offer")
    refused(await answer(market.client, own, "reject"), 403, "own_offer")
    ordinary = await offer(market.freelancer, room["id"], is_final=False)
    refused(await answer(market.client, ordinary), 409, "offer_not_final")
    # Superseded by the counteroffer, so the terms the other side no longer stands behind cannot be accepted.
    refused(await answer(market.freelancer, own), 409, "offer_not_pending")
    assert (await ok(await market.client.get(f"{API}/negotiations/{room['id']}")))["contract_id"] is None


async def test_reject_offer_keeps_the_room_open(market):
    room = await market.room()
    final = await offer(market.client, room["id"])
    detail = await ok(await answer(market.freelancer, final, "reject"))
    assert detail["status"] == "active" and detail["latest_offer"]["status"] == "rejected"
    refused(await answer(market.freelancer, final), 409, "offer_not_pending")
    assert "offer_rejected" in await notification_types(market.client)
    await ok(await answer(market.freelancer, await offer(market.client, room["id"], amount=2100)))


async def test_direct_accept_still_needs_the_freelancer(market, db):
    project = await new_project(market.client)
    proposal = await new_proposal(market.freelancer, project["id"], price=1800, delivery_days=14)
    room = await ok(await market.client.post(f"{API}/proposals/{proposal['id']}/accept"))
    final = room["latest_offer"]
    assert (final["amount"], final["delivery_days"], final["is_final"], final["status"]) == (1800, 14, True, "pending")
    assert final["client_accepted_at"] and final["freelancer_accepted_at"] is None
    assert room["contract_id"] is None and await count(db, Contract) == 0
    refused(await market.client.post(f"{API}/proposals/{proposal['id']}/accept"), 409)
    refused(await answer(market.client, final), 403, "own_offer")
    assert "proposal_accepted" in await notification_types(market.freelancer)
    assert (await ok(await answer(market.freelancer, final)))["contract_id"]
    assert await count(db, Contract) == 1


async def test_outsiders(market, make_user, client_for, anon_client):
    room = await market.room()
    final = await offer(market.client, room["id"])
    url = f"{API}/negotiations/{room['id']}"
    body = {"amount": 5, "delivery_days": 5, "note": "", "is_final": True}
    refused(await anon_client.get(url), 401)
    for role in ("client", "freelancer"):
        who = client_for(await make_user(role))
        refused(await who.get(url), 404)
        refused(await who.post(f"{url}/messages", json={"body": "hi"}), 404)
        refused(await who.post(f"{url}/offers", json=body), 404)
        refused(await answer(who, final), 404)
        refused(await answer(who, final, "reject"), 404)
        refused(await who.post(f"{url}/leave"), 404)
        assert (await ok(await who.get(f"{API}/negotiations")))["total"] == 0
    admin = client_for(await make_user("admin"))
    assert (await ok(await admin.get(url)))["id"] == room["id"]
    refused(await admin.post(f"{url}/messages", json={"body": "hi"}), 403)
    refused(await answer(admin, final), 403)


async def test_offer_of_another_room_is_not_found(market):
    first, second = await market.room(), await market.room()
    final = await offer(market.client, first["id"])
    refused(await answer(market.freelancer, final | {"negotiation_id": second["id"]}), 404)


async def test_leaving_ends_it(market):
    room = await market.room()
    final = await offer(market.client, room["id"])
    left = await ok(await market.freelancer.post(f"{API}/negotiations/{room['id']}/leave"))
    assert left["status"] == "rejected" and left["offers"][0]["status"] == "rejected"
    assert (await ok(await market.freelancer.get(f"{API}/proposals/{room['proposal_id']}")))["status"] == "rejected"
    refused(await answer(market.freelancer, final), 409, "negotiation_closed")
    refused(await market.client.post(f"{API}/negotiations/{room['id']}/messages", json={"body": "hello?"}), 409)


# --- concurrency: every request has its own session and database connection ---

async def test_concurrent_double_accept_creates_one_contract(market, db):
    final = await offer(market.client, (await market.room())["id"])
    results = await asyncio.gather(*(answer(market.freelancer, final) for _ in range(8)))
    assert sorted(r.status_code for r in results) == [200] + [409] * 7
    assert await count(db, Contract) == 1 and await count(db, Milestone) == 3


async def test_two_negotiations_on_one_project_close_at_once(market, make_user, client_for, db):
    project = await new_project(market.client)
    finals = []
    for _ in range(4):
        who = client_for(await make_user("freelancer"))
        room = await invite(market.client, (await new_proposal(who, project["id"]))["id"])
        finals.append((who, await offer(market.client, room["id"])))
    results = await asyncio.gather(*(answer(who, final) for who, final in finals))
    assert sorted(r.status_code for r in results) == [200, 409, 409, 409]
    assert await count(db, Contract) == 1
    statuses = sorted(await db.scalars(select(Negotiation.status)))
    assert statuses == ["agreed", "cancelled", "cancelled", "cancelled"]
    assert sorted(await db.scalars(select(Proposal.status))) == ["accepted", "rejected", "rejected", "rejected"]


async def test_simultaneous_offers_leave_one_pending(market, db):
    room = await market.room()
    sides = [market.client, market.freelancer] * 4
    offers = await asyncio.gather(*(offer(who, room["id"], amount=1000 + i) for i, who in enumerate(sides)))
    assert len({o["id"] for o in offers}) == 8
    pending = list(await db.scalars(select(Offer).where(Offer.status == OfferStatus.pending)))
    detail = await ok(await market.client.get(f"{API}/negotiations/{room['id']}"))
    assert [str(o.id) for o in pending] == [detail["latest_offer"]["id"]]
    assert [o["status"] for o in detail["offers"]] == ["superseded"] * 7 + ["pending"]


async def test_accept_races_with_a_replacement(market, db):
    """Either the accepted offer is the one named, or nobody accepted anything."""
    for _ in range(5):
        room = await market.room()
        final = await offer(market.client, room["id"], amount=2000)
        body = {"amount": 50, "delivery_days": 1, "note": "", "is_final": True}
        accepted, replaced = await asyncio.gather(
            answer(market.freelancer, final), market.client.post(f"{API}/negotiations/{room['id']}/offers", json=body)
        )
        assert sorted((accepted.status_code == 200, replaced.status_code == 201)) == [False, True]
        if accepted.status_code == 200:
            contract = await ok(await market.client.get(f"{API}/contracts/{accepted.json()['contract_id']}"))
            assert contract["agreed_price"] == 2000
        else:
            refused(accepted, 409, "offer_not_pending")


# --- expiry ---

async def test_expired_negotiation_refuses_every_write_before_the_sweep(market, db):
    room = await market.room()
    final = await offer(market.client, room["id"])
    await overdue(db)
    url = f"{API}/negotiations/{room['id']}"
    body = {"amount": 5, "delivery_days": 5, "note": "", "is_final": True}
    for response in (
        await answer(market.freelancer, final), await answer(market.freelancer, final, "reject"),
        await market.freelancer.post(f"{url}/offers", json=body), await market.client.post(f"{url}/leave"),
        await market.client.post(f"{url}/messages", json={"body": "hi"}),
    ):
        refused(response, 409, "negotiation_expired")
    assert (await ok(await market.client.get(url)))["status"] == "expired"
    assert (await ok(await market.client.get(f"{API}/negotiations?status=active")))["total"] == 0
    assert (await ok(await market.client.get(f"{API}/negotiations?status=expired")))["total"] == 1
    assert await count(db, Contract) == 0


async def test_sweep_expires_and_reinvite_reuses_the_room(market, db, redis):
    room = await market.room()
    stale = await offer(market.client, room["id"])
    assert await scheduler.expire_negotiations(db, redis) == 0
    await overdue(db)
    assert await scheduler.expire_negotiations(db, redis) == 1
    assert await scheduler.expire_negotiations(db, redis) == 0
    assert (await ok(await market.freelancer.get(f"{API}/proposals/{room['proposal_id']}")))["status"] == "submitted"

    again = await invite(market.client, room["proposal_id"])
    assert again["id"] == room["id"] and again["status"] == "active"
    # The terms from the first round are dead.
    refused(await answer(market.freelancer, stale), 409, "offer_not_pending")


async def test_reinvite_works_before_the_sweep_ran(market, db):
    room = await market.room()
    refused(await market.client.post(f"{API}/proposals/{room['proposal_id']}/invite"), 409)
    await overdue(db)
    assert (await invite(market.client, room["proposal_id"]))["status"] == "active"


async def test_sweep_and_accept_do_not_both_win(market, db, redis):
    final = await offer(market.client, (await market.room())["id"])
    await overdue(db)

    async def sweep():
        async with SessionLocal() as session:
            return await scheduler.expire_negotiations(session, redis)

    response, first, second = await asyncio.gather(answer(market.freelancer, final), sweep(), sweep())
    refused(response, 409)
    assert first + second == 1
    assert await count(db, Contract) == 0 and await db.scalar(select(Project.status)) == "open"


async def test_offer_and_message_limits(market):
    room = await market.room()
    url = f"{API}/negotiations/{room['id']}"
    for _ in range(30):
        await ok(await market.client.post(f"{url}/messages", json={"body": "hi"}), 201)
    refused(await market.client.post(f"{url}/messages", json={"body": "hi"}), 429, "rate_limited")
    await ok(await market.freelancer.post(f"{url}/messages", json={"body": "one limit per user"}), 201)
    for _ in range(20):
        await offer(market.client, room["id"], is_final=False)
    body = {"amount": 5, "delivery_days": 5, "note": "", "is_final": False}
    refused(await market.client.post(f"{url}/offers", json=body), 429, "rate_limited")
    refused(await market.freelancer.post(f"{url}/messages", json={"body": "x" * 2001}), 422)
    refused(await market.freelancer.post(f"{url}/messages", json={"body": "   "}), 422)


async def test_list_shows_latest_offer_and_message(market):
    older, newer = await market.room(), await market.room()
    await offer(market.client, older["id"], amount=1100, is_final=False)
    await offer(market.freelancer, older["id"], amount=1200, is_final=False)
    await ok(await market.client.post(f"{API}/negotiations/{older['id']}/messages", json={"body": "latest"}), 201)
    page = await ok(await market.freelancer.get(f"{API}/negotiations"))
    assert [n["id"] for n in page["items"]] == [older["id"], newer["id"]]  # most recently active first
    assert page["items"][0]["latest_offer"]["amount"] == 1200 and page["items"][0]["last_message"]["body"] == "latest"
    assert page["items"][1]["latest_offer"] is None and page["items"][1]["last_message"] is None


async def test_order_follows_the_lock_not_the_start_of_the_transaction(market, redis):
    """A writer that began first but had to wait must still come last, or the superseded offer would look like the latest."""
    room = await market.room()
    async with SessionLocal() as waiting:
        await waiting.execute(select(1))  # its transaction, and with it now(), starts here
        await offer(market.client, room["id"], amount=1000)
        data = OfferCreate(amount=1111, delivery_days=5, is_final=True)
        last = await negotiations.make_offer(waiting, redis, market.freelancer_user, room["id"], data, None)
    detail = await ok(await market.client.get(f"{API}/negotiations/{room['id']}"))
    assert detail["latest_offer"]["id"] == str(last.id)
    assert [o["status"] for o in detail["offers"]] == ["superseded", "pending"]
