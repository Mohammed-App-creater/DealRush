from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.core import sessions
from app.models import (
    AuditLog,
    Category,
    Negotiation,
    NegotiationStatus,
    Offer,
    OfferStatus,
    Project,
    ProjectStatus,
    Proposal,
    ProposalStatus,
    Report,
    User,
    UserStatus,
)
from tests.conftest import access_claims, sign


@pytest.fixture
async def admin(make_user):
    return await make_user("admin")


@pytest.fixture
def api(admin, client_for):
    return client_for(admin)


@pytest.fixture
async def project(db, make_user):
    owner = await make_user("client")
    project = Project(
        client_id=owner.id, title="Shop rebuild", summary="A new shop", description="Everything", category=Category.web_development,
        budget_min=100, budget_max=200, deadline=datetime.now(UTC) + timedelta(days=30))
    db.add(project)
    await db.commit()
    return project


async def test_suspension_takes_effect_at_once(api, make_user, client_for, session_client_for, keycloak, redis, db):
    user = await make_user("freelancer")
    bearer, browser = client_for(user), await session_client_for(user)
    assert (await bearer.get("/api/v1/me")).status_code == (await browser.get("/api/v1/me")).status_code == 200

    response = await api.post(f"/api/v1/admin/users/{user.id}/suspend")
    assert (response.status_code, response.json()["status"]) == (200, "suspended")
    assert (await browser.get("/api/v1/me")).status_code == 401
    assert (await bearer.get("/api/v1/me")).status_code == 401
    # Even a token issued after the suspension is refused.
    fresh = sign(access_claims(user.id, "freelancer", iat=int(datetime.now(UTC).timestamp()) + 2))
    blocked = await api.get("/api/v1/me", headers={"Authorization": f"Bearer {fresh}"})
    assert (blocked.status_code, blocked.json()["error"]["code"]) == (403, "account_suspended")
    assert await sessions.list_for(redis, user.id) == []
    assert keycloak.enabled[str(user.id)] is False
    assert keycloak.calls("POST", f"/users/{user.id}/logout")
    assert await db.scalar(select(AuditLog).where(AuditLog.action == "user.suspended"))

    assert (await api.post(f"/api/v1/admin/users/{user.id}/activate")).json()["status"] == "active"
    assert keycloak.enabled[str(user.id)] is True
    assert (await api.get("/api/v1/me", headers={"Authorization": f"Bearer {fresh}"})).status_code == 200


async def test_suspension_holds_when_keycloak_is_down(api, make_user, client_for, keycloak, db):
    user = await make_user("client")
    await api.get("/api/v1/me")
    keycloak.down = True
    assert (await api.post(f"/api/v1/admin/users/{user.id}/suspend")).status_code == 200
    assert (await client_for(user).get("/api/v1/me")).status_code in (401, 403)
    entry = await db.scalar(select(AuditLog).where(AuditLog.action == "user.keycloak_disable_failed"))
    assert entry.severity == "critical"
    assert (await api.post(f"/api/v1/admin/users/{user.id}/activate")).status_code == 503
    assert (await db.scalar(select(User.status).where(User.id == user.id))) == UserStatus.suspended


async def test_suspended_freelancer_leaves_public_pages(api, anon_client, make_user):
    user = await make_user("freelancer")
    assert (await anon_client.get(f"/api/v1/freelancers/{user.id}")).status_code == 200
    await api.post(f"/api/v1/admin/users/{user.id}/suspend")
    assert (await anon_client.get(f"/api/v1/freelancers/{user.id}")).status_code == 404


async def test_admin_cannot_suspend_self(api, admin):
    response = await api.post(f"/api/v1/admin/users/{admin.id}/suspend")
    assert (response.status_code, response.json()["error"]["code"]) == (409, "own_account")
    assert (await api.post(f"/api/v1/admin/users/{uuid4()}/suspend")).status_code == 404


async def test_user_filters(api, make_user):
    await make_user("client", display_name="Maya", email="maya@example.com")
    await make_user("freelancer", display_name="Liam", status=UserStatus.suspended)

    async def names(**params):
        return {u["display_name"] for u in (await api.get("/api/v1/admin/users", params=params)).json()["items"]}

    assert await names(q="MAYA@") == {"Maya"}
    assert await names(role="freelancer") == {"Liam"}
    assert await names(status="suspended") == {"Liam"}
    page = (await api.get("/api/v1/admin/users", params={"page_size": 1, "page": 2})).json()
    assert (page["total"], len(page["items"]), page["page"], page["page_size"]) == (3, 1, 2, 1)


async def test_remove_and_restore_project(api, anon_client, db, project, make_user):
    freelancer = await make_user("freelancer")
    proposal = Proposal(project_id=project.id, freelancer_id=freelancer.id, price=150, delivery_days=5, cover_letter="Hi",
                        status=ProposalStatus.negotiating)
    db.add(proposal)
    await db.flush()
    negotiation = Negotiation(project_id=project.id, proposal_id=proposal.id, client_id=project.client_id,
                              freelancer_id=freelancer.id, expires_at=datetime.now(UTC) + timedelta(hours=5))
    db.add(negotiation)
    await db.flush()
    offer = Offer(negotiation_id=negotiation.id, sender_id=freelancer.id, amount=150, delivery_days=5, is_final=True)
    db.add(offer)
    await db.commit()
    url = f"/api/v1/admin/projects/{project.id}"
    assert (await anon_client.get(f"/api/v1/projects/{project.id}")).status_code == 200

    removed = await api.post(f"{url}/remove")
    assert (removed.status_code, removed.json()["status"], removed.json()["proposal_count"]) == (200, "removed", 1)
    assert (await anon_client.get(f"/api/v1/projects/{project.id}")).status_code == 404
    for row in (proposal, negotiation, offer):
        await db.refresh(row)
    assert (proposal.status, negotiation.status, offer.status) == (
        ProposalStatus.submitted, NegotiationStatus.cancelled, OfferStatus.superseded)

    assert (await api.post(f"{url}/remove")).status_code == 409
    assert (await api.post(f"{url}/restore")).json()["status"] == "open"
    assert (await anon_client.get(f"/api/v1/projects/{project.id}")).status_code == 200


async def test_projects_under_contract_cannot_be_removed(api, db, project):
    project.status = ProjectStatus.in_progress
    await db.commit()
    assert (await api.post(f"/api/v1/admin/projects/{project.id}/remove")).status_code == 409
    listed = (await api.get("/api/v1/admin/projects", params={"q": "shop", "status": "in_progress"})).json()
    assert [p["id"] for p in listed["items"]] == [str(project.id)]


async def test_reports(api, db, project, make_user):
    report = Report(project_id=project.id, reporter_id=(await make_user("freelancer")).id, reason="Looks like spam")
    db.add(report)
    await db.commit()
    item = (await api.get("/api/v1/admin/reports", params={"status": "open"})).json()["items"][0]
    assert item["project"] == {"id": str(project.id), "title": "Shop rebuild", "status": "open"}
    resolved = await api.post(f"/api/v1/admin/reports/{report.id}/resolve")
    assert (resolved.status_code, resolved.json()["status"]) == (200, "resolved")
    assert (await api.post(f"/api/v1/admin/reports/{report.id}/dismiss")).status_code == 409


async def test_audit_logs_and_dashboard(api, client_for, make_user, project):
    outsider = await make_user("client")
    await client_for(outsider).get("/api/v1/admin/users")
    logs = (await api.get("/api/v1/admin/audit-logs", params={"action": "security.", "severity": "warning"})).json()
    assert logs["total"] == 1
    entry = logs["items"][0]
    assert entry["action"] == "security.access_denied"
    assert entry["actor"]["id"] == str(outsider.id)
    assert (entry["detail"]["path"], entry["ip"]) == ("/api/v1/admin/users", "127.0.0.1")

    body = (await api.get("/api/v1/admin/dashboard")).json()
    assert (body["total_users"], body["total_projects"], body["security_events"]) == (3, 1, 1)
    assert len(body["signups_by_day"]) == 7
    assert body["signups_by_day"][-1]["value"] == 3
    assert {c["label"]: c["value"] for c in body["projects_by_category"]}["Web Development"] == 1
    assert body["recent_activity"][0]["action"] == "security.access_denied"
