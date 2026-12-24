import logging
from datetime import UTC, datetime, timedelta
from uuid import UUID

from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import cache, oidc, sessions
from app.core.errors import Conflict, NotFound
from app.models import (
    Category,
    NegotiationStatus,
    Project,
    ProjectStatus,
    ProposalStatus,
    Report,
    ReportStatus,
    Severity,
    User,
    UserStatus,
)
from app.repositories import admin as repo
from app.repositories import negotiations as negotiations_repo
from app.repositories import projects as projects_repo
from app.repositories import proposals as proposals_repo
from app.repositories import users as users_repo
from app.schemas.admin import AdminDashboardOut, AuditLogOut
from app.schemas.dashboards import ChartPoint
from app.schemas.projects import ProjectSummary
from app.services import audit, negotiations, realtime
from app.services.projects import invalidate_project_caches, project_summaries

log = logging.getLogger("dealrush.admin")

CATEGORY_LABELS = {
    Category.web_development: "Web Development", Category.mobile_apps: "Mobile Apps", Category.ui_ux_design: "UI/UX Design",
    Category.data_ai: "Data & AI", Category.devops_cloud: "DevOps & Cloud", Category.writing_marketing: "Writing & Marketing",
}


async def dashboard(db: AsyncSession) -> AdminDashboardOut:
    now = datetime.now(UTC)
    days = [(now - timedelta(days=i)).date() for i in range(6, -1, -1)]
    since = datetime.combine(days[0], datetime.min.time(), UTC)
    signups = await repo.signups_by_day(db, since)
    categories = await repo.projects_by_category(db)
    recent, _ = await repo.audit_logs(db, None, None, 1, 10)
    return AdminDashboardOut(
        **await repo.totals(db, now, now - timedelta(days=7)),
        signups_by_day=[ChartPoint(label=d.strftime("%a"), value=signups.get(d.isoformat(), 0)) for d in days],
        projects_by_category=[ChartPoint(label=CATEGORY_LABELS[c], value=categories.get(c, 0)) for c in Category],
        recent_activity=[AuditLogOut.model_validate(entry) for entry in recent],
    )


# Users


async def _lock_other(db: AsyncSession, admin: User, user_id: UUID) -> User:
    if user_id == admin.id:
        raise Conflict("You cannot change the status of your own account.", "own_account")
    user = await users_repo.lock(db, user_id)
    if user is None:
        raise NotFound("User not found.")
    return user


async def suspend(db: AsyncSession, redis: Redis, admin: User, user_id: UUID, ip: str) -> User:
    """Our own database decides first, so access ends now even if Keycloak cannot be reached.
    Repeating the call repeats the Keycloak part."""
    user = await _lock_other(db, admin, user_id)
    user.status = UserStatus.suspended
    await audit.record(db, "user.suspended", actor_id=admin.id, resource_type="user", resource_id=user.id, ip=ip,
                       severity=Severity.warning)
    await db.commit()
    await sessions.drop_all(redis, user.id)
    await cache.invalidate(redis, "freelancer", "stats")
    try:
        await oidc.admin.set_enabled(user.id, False)
        await oidc.admin.logout_user(user.id)
    except oidc.KeycloakUnavailable:
        log.error("keycloak_disable_failed", extra={"user_id": str(user.id)})
        await audit.record_now("user.keycloak_disable_failed", actor_id=admin.id, resource_type="user", resource_id=user.id,
                               ip=ip, severity=Severity.critical)
    return user


async def activate(db: AsyncSession, redis: Redis, admin: User, user_id: UUID, ip: str) -> User:
    user = await _lock_other(db, admin, user_id)
    await oidc.admin.set_enabled(user.id, True)  # first: an active account that cannot sign in helps nobody
    user.status = UserStatus.active
    await audit.record(db, "user.activated", actor_id=admin.id, resource_type="user", resource_id=user.id, ip=ip)
    await db.commit()
    await cache.invalidate(redis, "freelancer", "stats")
    return user


# Projects


async def list_projects(
    db: AsyncSession, q: str | None, status: ProjectStatus | None, page: int, page_size: int
) -> tuple[list[ProjectSummary], int]:
    rows, total = await repo.projects(db, q, status, page, page_size)
    return await project_summaries(db, rows), total


async def _set_project_status(
    db: AsyncSession, redis: Redis, admin: User, project_id: UUID, ip: str, before: ProjectStatus, after: ProjectStatus, action: str
) -> ProjectSummary:
    project: Project | None = await projects_repo.lock(db, project_id)
    if project is None:
        raise NotFound("Project not found.")
    if project.status is not before:
        raise Conflict(f"Only a project that is {before.value} can be changed this way.", "invalid_project_status")
    project.status = after
    events: realtime.Events = []
    if after is ProjectStatus.removed:
        for negotiation in await negotiations_repo.lock_active(db, project_id):
            await negotiations.end(db, negotiation, NegotiationStatus.cancelled, events)
        for proposal in await proposals_repo.lock_undecided(db, project_id):
            proposal.status = ProposalStatus.submitted  # still there if the project is restored
    await audit.record(db, action, actor_id=admin.id, resource_type="project", resource_id=project_id, ip=ip,
                       severity=Severity.warning if after is ProjectStatus.removed else Severity.info)
    await db.commit()
    await invalidate_project_caches(redis)
    await realtime.publish(redis, events)
    stored = await projects_repo.get(db, project_id)
    assert stored is not None
    return (await project_summaries(db, [stored]))[0]


async def remove_project(db: AsyncSession, redis: Redis, admin: User, project_id: UUID, ip: str) -> ProjectSummary:
    return await _set_project_status(
        db, redis, admin, project_id, ip, ProjectStatus.open, ProjectStatus.removed, "project.removed")


async def restore_project(db: AsyncSession, redis: Redis, admin: User, project_id: UUID, ip: str) -> ProjectSummary:
    return await _set_project_status(
        db, redis, admin, project_id, ip, ProjectStatus.removed, ProjectStatus.open, "project.restored")


# Reports


async def close_report(db: AsyncSession, admin: User, report_id: UUID, status: ReportStatus, ip: str) -> Report:
    report = await repo.lock_report(db, report_id)
    if report is None:
        raise NotFound("Report not found.")
    if report.status is not ReportStatus.open:
        raise Conflict("This report has already been handled.", "report_closed")
    report.status = status
    await audit.record(db, f"report.{status.value}", actor_id=admin.id, resource_type="report", resource_id=report.id, ip=ip)
    await db.commit()
    return report
