from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import func, literal_column, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Contract,
    ContractStatus,
    Negotiation,
    NegotiationStatus,
    Project,
    ProjectStatus,
    Proposal,
    ProposalStatus,
)


def _count(*where):
    return select(func.count()).where(*where).scalar_subquery()


def _sum_completed(party_column, user_id: UUID):
    return select(func.coalesce(func.sum(Contract.agreed_price), 0)).where(
        party_column == user_id, Contract.status == ContractStatus.completed
    ).scalar_subquery()


async def client_totals(db: AsyncSession, user_id: UUID, now: datetime) -> dict:
    proposals = (
        select(func.count()).select_from(Proposal).join(Project)
        .where(Project.client_id == user_id, Proposal.status != ProposalStatus.withdrawn).scalar_subquery()
    )
    return dict((await db.execute(select(
        _count(Project.client_id == user_id).label("total_projects"),
        _count(Project.client_id == user_id, Project.status.in_([ProjectStatus.open, ProjectStatus.in_progress]))
        .label("active_projects"),
        proposals.label("total_proposals"),
        _count(Negotiation.client_id == user_id, Negotiation.status == NegotiationStatus.active, Negotiation.expires_at > now)
        .label("active_negotiations"),
        _count(Contract.client_id == user_id, Contract.status == ContractStatus.completed).label("completed_contracts"),
        _sum_completed(Contract.client_id, user_id).label("total_spent"),
    ))).mappings().one())


async def freelancer_totals(db: AsyncSession, user_id: UUID, now: datetime) -> dict:
    return dict((await db.execute(select(
        _count(Project.status == ProjectStatus.open).label("available_projects"),
        _count(Proposal.freelancer_id == user_id, Proposal.status != ProposalStatus.withdrawn).label("submitted_proposals"),
        _count(
            Negotiation.freelancer_id == user_id, Negotiation.status == NegotiationStatus.active, Negotiation.expires_at > now
        ).label("pending_negotiations"),
        _count(Contract.freelancer_id == user_id, Contract.status.in_([ContractStatus.active, ContractStatus.submitted]))
        .label("active_contracts"),
        _count(Contract.freelancer_id == user_id, Contract.status == ContractStatus.completed).label("completed_projects"),
        _sum_completed(Contract.freelancer_id, user_id).label("total_earnings"),
    ))).mappings().one())


async def proposals_by_day(db: AsyncSession, client_id: UUID, since: datetime) -> dict[str, int]:
    # Explicit UTC so the buckets do not depend on the database session's time zone.
    day = func.to_char(func.timezone("UTC", Proposal.created_at), "YYYY-MM-DD").label("day")
    rows = await db.execute(
        select(day, func.count()).select_from(Proposal).join(Project)
        .where(Project.client_id == client_id, Proposal.created_at >= since, Proposal.status != ProposalStatus.withdrawn)
        .group_by(literal_column("day"))
    )
    return dict(rows.all())


async def earnings_by_month(db: AsyncSession, freelancer_id: UUID, since: datetime) -> dict[str, Decimal]:
    month = func.to_char(func.timezone("UTC", Contract.completed_at), "YYYY-MM").label("month")
    rows = await db.execute(
        select(month, func.sum(Contract.agreed_price))
        .where(
            Contract.freelancer_id == freelancer_id, Contract.status == ContractStatus.completed,
            Contract.completed_at >= since,
        ).group_by(literal_column("month"))
    )
    return dict(rows.all())


async def project_performance(db: AsyncSession, client_id: UUID, limit: int) -> list[dict]:
    count = func.count(Proposal.id)
    rows = await db.execute(
        select(
            Project.id.label("project_id"), Project.title, count.label("proposals"),
            func.round(func.avg(Proposal.price), 2).label("avg_price"), Project.budget_max,
        ).join(Proposal, (Proposal.project_id == Project.id) & (Proposal.status != ProposalStatus.withdrawn))
        .where(Project.client_id == client_id).group_by(Project.id).order_by(count.desc(), Project.created_at.desc()).limit(limit)
    )
    return [dict(r) for r in rows.mappings()]
