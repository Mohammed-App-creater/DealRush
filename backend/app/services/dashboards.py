from datetime import UTC, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User
from app.repositories import dashboards as repo
from app.repositories import negotiations as negotiations_repo
from app.repositories import notifications as notifications_repo
from app.repositories import projects as projects_repo
from app.repositories import proposals as proposals_repo
from app.schemas.dashboards import Activity, ChartPoint, ClientDashboard, FreelancerDashboard, RecentMessage
from app.schemas.negotiations import MessageOut
from app.services.projects import project_summaries
from app.services.proposals import serialise as serialise_proposals

RECENT = 5
ACTIVITY = 8


async def _activity(db: AsyncSession, user: User) -> list[Activity]:
    """Notifications already are the record of what happened to this user."""
    rows, _ = await notifications_repo.list_for_user(db, user.id, False, 1, ACTIVITY)
    return [
        Activity(id=n.id, kind=n.type.value, text=n.body or n.title, link=n.link or None, created_at=n.created_at)
        for n in rows
    ]


async def client_dashboard(db: AsyncSession, user: User) -> ClientDashboard:
    now = datetime.now(UTC)
    days = [(now - timedelta(days=i)).date() for i in range(6, -1, -1)]
    since = datetime.combine(days[0], datetime.min.time(), UTC)
    by_day = await repo.proposals_by_day(db, user.id, since)
    recent, _ = await projects_repo.list_for_client(db, user.id, None, 1, RECENT)
    return ClientDashboard(
        **await repo.client_totals(db, user.id, now),
        proposals_by_day=[ChartPoint(label=d.strftime("%a"), value=by_day.get(d.isoformat(), 0)) for d in days],
        project_performance=await repo.project_performance(db, user.id, RECENT),
        recent_projects=await project_summaries(db, recent),
        recent_activity=await _activity(db, user),
    )


async def freelancer_dashboard(db: AsyncSession, user: User) -> FreelancerDashboard:
    now = datetime.now(UTC)
    index = now.year * 12 + now.month - 1
    months = [datetime(i // 12, i % 12 + 1, 1, tzinfo=UTC) for i in range(index - 5, index + 1)]
    by_month = await repo.earnings_by_month(db, user.id, months[0])
    proposals, _ = await proposals_repo.list_for_freelancer(db, user.id, None, 1, RECENT)
    negotiations, _ = await negotiations_repo.list_for_user(db, user.id, None, now, 1, 20)
    last = await negotiations_repo.last_messages(db, [n.id for n in negotiations], not_from=user.id)
    messages = [
        RecentMessage(negotiation_id=n.id, project_title=n.project.title, message=MessageOut.model_validate(last[n.id]))
        for n in negotiations if n.id in last
    ]
    messages.sort(key=lambda m: m.message.created_at, reverse=True)
    return FreelancerDashboard(
        **await repo.freelancer_totals(db, user.id, now),
        earnings_by_month=[ChartPoint(label=m.strftime("%b"), value=by_month.get(m.strftime("%Y-%m"), 0)) for m in months],
        recent_proposals=await serialise_proposals(db, proposals),
        recent_messages=messages[:RECENT],
        recent_activity=await _activity(db, user),
    )
