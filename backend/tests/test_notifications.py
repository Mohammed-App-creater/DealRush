from tests import marketplace
from tests.marketplace import API, new_project, new_proposal, ok, refused

market = marketplace.market


async def test_read_one_then_all(market, make_user, client_for, anon_client):
    project = await new_project(market.client)
    for _ in range(3):
        await new_proposal(client_for(await make_user("freelancer")), project["id"])
    base = f"{API}/notifications"
    page = await ok(await market.client.get(base))
    assert page["total"] == 3 and page["items"][0]["link"] == f"/projects/{project['id']}/proposals"
    assert (await ok(await market.client.get(f"{base}/unread-count"))) == {"count": 3}

    mine = f"{base}/{page['items'][0]['id']}/read"
    refused(await market.freelancer.post(mine), 404)
    refused(await anon_client.get(base), 401)
    read = await ok(await market.client.post(mine))
    assert read["read_at"] and (await ok(await market.client.post(mine)))["read_at"] == read["read_at"]
    assert (await ok(await market.client.get(f"{base}?unread=true")))["total"] == 2

    assert (await market.freelancer.post(f"{base}/read-all")).status_code == 204
    assert (await ok(await market.client.get(f"{base}/unread-count"))) == {"count": 2}
    assert (await market.client.post(f"{base}/read-all")).status_code == 204
    assert (await ok(await market.client.get(f"{base}/unread-count"))) == {"count": 0}


async def test_chat_leaves_one_unread_notification_per_room(market):
    room = await market.room()
    for text in ("one", "two", "three"):
        await ok(await market.client.post(f"{API}/negotiations/{room['id']}/messages", json={"body": text}), 201)
    page = await ok(await market.freelancer.get(f"{API}/notifications"))
    assert [n["type"] for n in page["items"]] == ["negotiation_message", "negotiation_started"]
