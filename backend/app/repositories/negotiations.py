from collections.abc import Collection
from datetime import datetime
from uuid import UUID

from sqlalchemy import and_, func, or_, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.models import Contract, Negotiation, NegotiationMessage, NegotiationStatus, Offer, OfferStatus

_PARTIES = (joinedload(Negotiation.project), joinedload(Negotiation.client), joinedload(Negotiation.freelancer))


async def get(db: AsyncSession, negotiation_id: UUID) -> Negotiation | None:
    stmt = select(Negotiation).where(Negotiation.id == negotiation_id).options(*_PARTIES, joinedload(Negotiation.proposal))
    return await db.scalar(stmt.execution_options(populate_existing=True))


async def lock(db: AsyncSession, negotiation_id: UUID) -> Negotiation:
    stmt = select(Negotiation).where(Negotiation.id == negotiation_id).with_for_update(key_share=True)
    return (await db.scalars(stmt.execution_options(populate_existing=True))).one()


async def lock_by_proposal(db: AsyncSession, proposal_id: UUID) -> Negotiation | None:
    stmt = select(Negotiation).where(Negotiation.proposal_id == proposal_id).with_for_update(key_share=True)
    return await db.scalar(stmt.execution_options(populate_existing=True))


async def lock_active(db: AsyncSession, project_id: UUID) -> list[Negotiation]:
    stmt = select(Negotiation).where(
        Negotiation.project_id == project_id, Negotiation.status == NegotiationStatus.active
    ).order_by(Negotiation.id).with_for_update(key_share=True)
    return list(await db.scalars(stmt.execution_options(populate_existing=True)))


async def list_for_user(
    db: AsyncSession, user_id: UUID, status: NegotiationStatus | None, now: datetime, page: int, page_size: int
) -> tuple[list[Negotiation], int]:
    stmt = select(Negotiation).where(or_(Negotiation.client_id == user_id, Negotiation.freelancer_id == user_id))
    # Overdue rows count as expired even before the background sweep has marked them.
    overdue = and_(Negotiation.status == NegotiationStatus.active, Negotiation.expires_at <= now)
    if status == NegotiationStatus.active:
        stmt = stmt.where(Negotiation.status == status, Negotiation.expires_at > now)
    elif status == NegotiationStatus.expired:
        stmt = stmt.where(or_(Negotiation.status == status, overdue))
    elif status:
        stmt = stmt.where(Negotiation.status == status)
    total = await db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = await db.scalars(
        stmt.options(*_PARTIES).order_by(Negotiation.updated_at.desc(), Negotiation.id)
        .limit(page_size).offset((page - 1) * page_size)
    )
    return list(rows), total or 0


async def overdue_ids(db: AsyncSession, now: datetime, limit: int) -> list[UUID]:
    return list(await db.scalars(
        select(Negotiation.id).where(Negotiation.status == NegotiationStatus.active, Negotiation.expires_at <= now)
        .order_by(Negotiation.expires_at).limit(limit)
    ))


async def pending_offer(db: AsyncSession, negotiation_id: UUID) -> Offer | None:
    """At most one, guaranteed by a partial unique index."""
    stmt = select(Offer).where(Offer.negotiation_id == negotiation_id, Offer.status == OfferStatus.pending)
    return await db.scalar(stmt.execution_options(populate_existing=True))


async def get_offer(db: AsyncSession, negotiation_id: UUID, offer_id: UUID) -> Offer | None:
    stmt = select(Offer).where(Offer.id == offer_id, Offer.negotiation_id == negotiation_id)
    return await db.scalar(stmt.execution_options(populate_existing=True))


async def offers(db: AsyncSession, negotiation_id: UUID, limit: int) -> list[Offer]:
    """The newest `limit`, oldest first."""
    stmt = select(Offer).where(Offer.negotiation_id == negotiation_id)
    rows = await db.scalars(
        stmt.order_by(Offer.created_at.desc(), Offer.id).limit(limit).execution_options(populate_existing=True)
    )
    return list(rows)[::-1]


async def messages(db: AsyncSession, negotiation_id: UUID, limit: int) -> list[NegotiationMessage]:
    """The newest `limit`, oldest first."""
    stmt = select(NegotiationMessage).where(NegotiationMessage.negotiation_id == negotiation_id)
    rows = await db.scalars(
        stmt.options(joinedload(NegotiationMessage.sender))
        .order_by(NegotiationMessage.created_at.desc(), NegotiationMessage.id).limit(limit)
    )
    return list(rows)[::-1]


async def latest_offers(db: AsyncSession, ids: Collection[UUID]) -> dict[UUID, Offer]:
    rows = await db.scalars(
        select(Offer).where(Offer.negotiation_id.in_(ids)).ext(distinct_on(Offer.negotiation_id))
        .order_by(Offer.negotiation_id, Offer.created_at.desc(), Offer.id)
    )
    return {o.negotiation_id: o for o in rows}


async def last_messages(
    db: AsyncSession, ids: Collection[UUID], not_from: UUID | None = None
) -> dict[UUID, NegotiationMessage]:
    stmt = select(NegotiationMessage).where(NegotiationMessage.negotiation_id.in_(ids))
    if not_from:
        stmt = stmt.where(NegotiationMessage.sender_id != not_from)
    rows = await db.scalars(
        stmt.options(joinedload(NegotiationMessage.sender)).ext(distinct_on(NegotiationMessage.negotiation_id))
        .order_by(NegotiationMessage.negotiation_id, NegotiationMessage.created_at.desc(), NegotiationMessage.id)
    )
    return {m.negotiation_id: m for m in rows}


async def contract_id(db: AsyncSession, negotiation_id: UUID) -> UUID | None:
    return await db.scalar(select(Contract.id).where(Contract.negotiation_id == negotiation_id))
