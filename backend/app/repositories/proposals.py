from collections.abc import Collection
from uuid import UUID

from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.models import Contract, ContractStatus, FreelancerProfile, Negotiation, Proposal, ProposalStatus

_OPTIONS = (joinedload(Proposal.project), joinedload(Proposal.freelancer))
_ORDER = {
    "newest": (Proposal.created_at.desc(), Proposal.id),
    "price": (Proposal.price.asc(), Proposal.id),
    "delivery": (Proposal.delivery_days.asc(), Proposal.id),
}


async def get(db: AsyncSession, proposal_id: UUID) -> Proposal | None:
    stmt = select(Proposal).where(Proposal.id == proposal_id).options(*_OPTIONS)
    return await db.scalar(stmt.execution_options(populate_existing=True))


async def lock(db: AsyncSession, proposal_id: UUID) -> Proposal:
    """Only with the project row already locked."""
    stmt = select(Proposal).where(Proposal.id == proposal_id).with_for_update(key_share=True)
    return (await db.scalars(stmt.execution_options(populate_existing=True))).one()


async def lock_undecided(db: AsyncSession, project_id: UUID) -> list[Proposal]:
    stmt = select(Proposal).where(
        Proposal.project_id == project_id, Proposal.status.in_([ProposalStatus.submitted, ProposalStatus.negotiating])
    ).order_by(Proposal.id).with_for_update(key_share=True)
    return list(await db.scalars(stmt.execution_options(populate_existing=True)))


async def id_for(db: AsyncSession, project_id: UUID, freelancer_id: UUID) -> UUID | None:
    return await db.scalar(
        select(Proposal.id).where(Proposal.project_id == project_id, Proposal.freelancer_id == freelancer_id)
    )


async def _page(db: AsyncSession, stmt: Select, sort: str, page: int, page_size: int) -> tuple[list[Proposal], int]:
    total = await db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = await db.scalars(
        stmt.options(*_OPTIONS).order_by(*_ORDER[sort]).limit(page_size).offset((page - 1) * page_size)
    )
    return list(rows), total or 0


async def list_for_project(
    db: AsyncSession, project_id: UUID, sort: str, page: int, page_size: int
) -> tuple[list[Proposal], int]:
    stmt = select(Proposal).where(Proposal.project_id == project_id, Proposal.status != ProposalStatus.withdrawn)
    return await _page(db, stmt, sort, page, page_size)


async def list_for_freelancer(
    db: AsyncSession, freelancer_id: UUID, status: ProposalStatus | None, page: int, page_size: int
) -> tuple[list[Proposal], int]:
    stmt = select(Proposal).where(Proposal.freelancer_id == freelancer_id)
    if status:
        stmt = stmt.where(Proposal.status == status)
    return await _page(db, stmt, "newest", page, page_size)


async def headlines(db: AsyncSession, user_ids: Collection[UUID]) -> dict[UUID, str]:
    rows = await db.execute(
        select(FreelancerProfile.user_id, FreelancerProfile.headline).where(FreelancerProfile.user_id.in_(user_ids))
    )
    return dict(rows.all())


async def completed_contracts(db: AsyncSession, user_ids: Collection[UUID]) -> dict[UUID, int]:
    rows = await db.execute(
        select(Contract.freelancer_id, func.count())
        .where(Contract.freelancer_id.in_(user_ids), Contract.status == ContractStatus.completed)
        .group_by(Contract.freelancer_id)
    )
    return dict(rows.all())


async def negotiation_ids(db: AsyncSession, proposal_ids: Collection[UUID]) -> dict[UUID, UUID]:
    rows = await db.execute(
        select(Negotiation.proposal_id, Negotiation.id).where(Negotiation.proposal_id.in_(proposal_ids))
    )
    return dict(rows.all())
