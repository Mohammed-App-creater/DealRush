from collections.abc import Collection
from dataclasses import dataclass, field
from decimal import Decimal
from uuid import UUID

from sqlalchemy import Select, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload, selectinload

from app.models import (
    Category,
    Contract,
    ContractStatus,
    Project,
    ProjectStatus,
    Proposal,
    ProposalStatus,
    Role,
    Skill,
    User,
    UserStatus,
)

_OPTIONS = (joinedload(Project.client), selectinload(Project.skills))
_ORDER = {
    "newest": (Project.created_at.desc(), Project.id),
    "budget_high": (Project.budget_max.desc(), Project.id),
    "budget_low": (Project.budget_min.asc(), Project.id),
}


@dataclass
class ProjectFilters:
    q: str | None = None
    category: Category | None = None
    budget_min: Decimal | None = None
    budget_max: Decimal | None = None
    skills: list[str] = field(default_factory=list)
    sort: str = "newest"


async def get(db: AsyncSession, project_id: UUID) -> Project | None:
    # populate_existing: callers use this after a commit to serialise what is really stored.
    stmt = select(Project).where(Project.id == project_id).options(*_OPTIONS)
    return await db.scalar(stmt.execution_options(populate_existing=True))


async def lock(db: AsyncSession, project_id: UUID) -> Project | None:
    """The first lock of every write in a project's aggregate. populate_existing re-reads the row after waiting.

    key_share=True (FOR NO KEY UPDATE) still excludes other lockers but not foreign key checks from unrelated inserts.
    """
    stmt = select(Project).where(Project.id == project_id).with_for_update(key_share=True)
    return await db.scalar(stmt.execution_options(populate_existing=True))


async def _page(db: AsyncSession, stmt: Select, order, page: int, page_size: int) -> tuple[list[Project], int]:
    total = await db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = await db.scalars(stmt.options(*_OPTIONS).order_by(*order).limit(page_size).offset((page - 1) * page_size))
    return list(rows), total or 0


async def search_open(db: AsyncSession, f: ProjectFilters, page: int, page_size: int) -> tuple[list[Project], int]:
    stmt = select(Project).where(Project.status == ProjectStatus.open)
    if f.q:
        # autoescape: % and _ typed by the user are matched literally.
        stmt = stmt.where(or_(
            Project.title.icontains(f.q, autoescape=True),
            Project.summary.icontains(f.q, autoescape=True),
            Project.description.icontains(f.q, autoescape=True),
            Project.skills.any(Skill.name.icontains(f.q, autoescape=True)),
        ))
    if f.category:
        stmt = stmt.where(Project.category == f.category)
    # The project's budget range has to overlap the requested one.
    if f.budget_min is not None:
        stmt = stmt.where(Project.budget_max >= f.budget_min)
    if f.budget_max is not None:
        stmt = stmt.where(Project.budget_min <= f.budget_max)
    if f.skills:
        stmt = stmt.where(Project.skills.any(Skill.slug.in_(f.skills)))
    return await _page(db, stmt, _ORDER[f.sort], page, page_size)


async def list_for_client(
    db: AsyncSession, client_id: UUID, status: ProjectStatus | None, page: int, page_size: int
) -> tuple[list[Project], int]:
    stmt = select(Project).where(Project.client_id == client_id)
    if status:
        stmt = stmt.where(Project.status == status)
    return await _page(db, stmt, _ORDER["newest"], page, page_size)


async def featured(db: AsyncSession, limit: int) -> list[Project]:
    """Open projects drawing the most competition."""
    count = (
        select(func.count()).where(Proposal.project_id == Project.id, Proposal.status != ProposalStatus.withdrawn)
        .correlate(Project).scalar_subquery()
    )
    stmt = select(Project).where(Project.status == ProjectStatus.open).options(*_OPTIONS)
    return list(await db.scalars(stmt.order_by(count.desc(), *_ORDER["newest"]).limit(limit)))


async def proposal_counts(db: AsyncSession, project_ids: Collection[UUID]) -> dict[UUID, int]:
    if not project_ids:
        return {}
    rows = await db.execute(
        select(Proposal.project_id, func.count())
        .where(Proposal.project_id.in_(project_ids), Proposal.status != ProposalStatus.withdrawn)
        .group_by(Proposal.project_id)
    )
    return dict(rows.all())


async def has_proposals(db: AsyncSession, project_id: UUID) -> bool:
    return bool(await db.scalar(select(select(Proposal.id).where(Proposal.project_id == project_id).exists())))


async def contract_id_for_party(db: AsyncSession, project_id: UUID, user_id: UUID) -> UUID | None:
    return await db.scalar(select(Contract.id).where(
        Contract.project_id == project_id, or_(Contract.client_id == user_id, Contract.freelancer_id == user_id)
    ))


async def skills_by_ids(db: AsyncSession, ids: Collection[UUID]) -> list[Skill]:
    return list(await db.scalars(select(Skill).where(Skill.id.in_(ids)))) if ids else []


async def platform_stats(db: AsyncSession) -> dict:
    by_category = dict((await db.execute(
        select(Project.category, func.count()).where(Project.status == ProjectStatus.open).group_by(Project.category)
    )).all())
    freelancers, completed, value = (await db.execute(select(
        select(func.count()).where(User.role == Role.freelancer, User.status == UserStatus.active).scalar_subquery(),
        select(func.count()).where(Contract.status == ContractStatus.completed).scalar_subquery(),
        select(func.coalesce(func.sum(Contract.agreed_price), 0)).scalar_subquery(),
    ))).one()
    return {
        "open_projects": sum(by_category.values()),
        "freelancers": freelancers,
        "contracts_completed": completed,
        "value_negotiated": value,
        "categories": [{"category": c, "open_projects": by_category.get(c, 0)} for c in Category],
    }
