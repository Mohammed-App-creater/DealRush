from datetime import datetime
from uuid import UUID

from sqlalchemy import Select, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload, selectinload

from app.models import (
    AuditLog,
    Category,
    Contract,
    ContractStatus,
    Negotiation,
    NegotiationStatus,
    Project,
    ProjectStatus,
    Report,
    ReportStatus,
    Role,
    Severity,
    User,
    UserStatus,
)


async def _page(db: AsyncSession, stmt: Select, model, options, page: int, page_size: int) -> tuple[list, int]:
    total = await db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = await db.scalars(
        stmt.options(*options).order_by(model.created_at.desc(), model.id).limit(page_size).offset((page - 1) * page_size)
    )
    return list(rows), total or 0


async def users(
    db: AsyncSession, q: str | None, role: Role | None, status: UserStatus | None, page: int, page_size: int
) -> tuple[list[User], int]:
    stmt = select(User)
    if q:
        stmt = stmt.where(or_(User.display_name.icontains(q, autoescape=True), User.email.icontains(q, autoescape=True)))
    if role:
        stmt = stmt.where(User.role == role)
    if status:
        stmt = stmt.where(User.status == status)
    return await _page(db, stmt, User, (), page, page_size)


async def projects(
    db: AsyncSession, q: str | None, status: ProjectStatus | None, page: int, page_size: int
) -> tuple[list[Project], int]:
    stmt = select(Project)
    if q:
        stmt = stmt.where(or_(Project.title.icontains(q, autoescape=True), Project.summary.icontains(q, autoescape=True)))
    if status:
        stmt = stmt.where(Project.status == status)
    return await _page(db, stmt, Project, (joinedload(Project.client), selectinload(Project.skills)), page, page_size)


_REPORT_OPTIONS = (joinedload(Report.project), joinedload(Report.reporter))


async def reports(db: AsyncSession, status: ReportStatus | None, page: int, page_size: int) -> tuple[list[Report], int]:
    stmt = select(Report)
    if status:
        stmt = stmt.where(Report.status == status)
    return await _page(db, stmt, Report, _REPORT_OPTIONS, page, page_size)


async def lock_report(db: AsyncSession, report_id: UUID) -> Report | None:
    stmt = select(Report).where(Report.id == report_id).options(*_REPORT_OPTIONS).with_for_update(of=Report)
    return await db.scalar(stmt.execution_options(populate_existing=True))


async def audit_logs(
    db: AsyncSession, action: str | None, severity: Severity | None, page: int, page_size: int
) -> tuple[list[AuditLog], int]:
    stmt = select(AuditLog)
    if action:
        stmt = stmt.where(AuditLog.action.startswith(action, autoescape=True))
    if severity:
        stmt = stmt.where(AuditLog.severity == severity)
    return await _page(db, stmt, AuditLog, (joinedload(AuditLog.actor),), page, page_size)


async def totals(db: AsyncSession, now: datetime, since: datetime) -> dict[str, int]:
    def count(model, *where):
        return select(func.count()).select_from(model).where(*where).scalar_subquery()

    row = (await db.execute(select(
        count(User).label("total_users"),
        count(Project).label("total_projects"),
        count(Negotiation, Negotiation.status == NegotiationStatus.active, Negotiation.expires_at > now).label("active_negotiations"),
        count(Contract, Contract.status == ContractStatus.completed).label("completed_contracts"),
        count(User, User.status == UserStatus.suspended).label("suspended_users"),
        count(AuditLog, AuditLog.severity != Severity.info, AuditLog.created_at >= since).label("security_events"),
    ))).one()
    return dict(row._mapping)


async def signups_by_day(db: AsyncSession, since: datetime) -> dict[str, int]:
    day = func.to_char(func.timezone("UTC", User.created_at), "YYYY-MM-DD")
    rows = await db.execute(select(day, func.count()).where(User.created_at >= since).group_by(day))
    return dict(rows.all())


async def projects_by_category(db: AsyncSession) -> dict[Category, int]:
    rows = await db.execute(select(Project.category, func.count()).group_by(Project.category))
    return dict(rows.all())
