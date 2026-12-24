"""Short cuts through the public API for the marketplace tests. Not a test module."""
from datetime import UTC, datetime, timedelta

import httpx
import pytest

API = "/api/v1"


def project_body(**overrides) -> dict:
    return {
        "title": "Rebuild our web shop", "summary": "A faster shop on a modern stack.",
        "description": "Product list, search, basket and a content area for our team.", "category": "web_development",
        "budget_min": 1000, "budget_max": 3000, "deadline": (datetime.now(UTC) + timedelta(days=30)).isoformat(),
        "skill_ids": [], "status": "open",
    } | overrides


def proposal_body(**overrides) -> dict:
    return {"price": 2500, "delivery_days": 20, "cover_letter": "I have built three shops like this one."} | overrides


async def ok(response, status: int = 200):
    assert response.status_code == status, response.text
    return response.json() if response.content else None


def refused(response: httpx.Response, status: int, code: str | None = None) -> None:
    assert response.status_code == status, response.text
    if code:
        assert response.json()["error"]["code"] == code


async def new_project(client, **overrides) -> dict:
    return await ok(await client.post(f"{API}/projects", json=project_body(**overrides)), 201)


async def new_proposal(freelancer, project_id: str, **overrides) -> dict:
    return await ok(await freelancer.post(f"{API}/projects/{project_id}/proposals", json=proposal_body(**overrides)), 201)


async def invite(client, proposal_id: str) -> dict:
    return await ok(await client.post(f"{API}/proposals/{proposal_id}/invite"))


async def offer(who, negotiation_id: str, amount=2000, is_final=True, delivery_days=10) -> dict:
    body = {"amount": amount, "delivery_days": delivery_days, "note": "", "is_final": is_final}
    return await ok(await who.post(f"{API}/negotiations/{negotiation_id}/offers", json=body), 201)


def answer(who, offer_: dict, verb: str = "accept"):
    return who.post(f"{API}/negotiations/{offer_['negotiation_id']}/offers/{offer_['id']}/{verb}")


async def notification_types(who) -> list[str]:
    page = await ok(await who.get(f"{API}/notifications?page_size=50"))
    return [n["type"] for n in page["items"]]


class Market:
    """A client and a freelancer with API clients, plus the usual steps."""

    def __init__(self, client_user, freelancer_user, client, freelancer):
        self.client_user, self.freelancer_user = client_user, freelancer_user
        self.client, self.freelancer = client, freelancer

    async def room(self, **proposal) -> dict:
        project = await new_project(self.client)
        return await invite(self.client, (await new_proposal(self.freelancer, project["id"], **proposal))["id"])

    async def contract(self, amount=2000) -> dict:
        final = await offer(self.client, (await self.room())["id"], amount=amount)
        agreed = await ok(await answer(self.freelancer, final))
        return await ok(await self.client.get(f"{API}/contracts/{agreed['contract_id']}"))


@pytest.fixture
async def market(make_user, client_for) -> Market:
    client, freelancer = await make_user("client"), await make_user("freelancer")
    return Market(client, freelancer, client_for(client), client_for(freelancer))
