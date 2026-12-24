from datetime import datetime
from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload, selectinload

from app.models import Contract, ContractStatus

_OPTIONS = (
    joinedload(Contract.project), joinedload(Contract.client), joinedload(Contract.freelancer),
    selectinload(Contract.milestones),
)


async def get(db: AsyncSession, contract_id: UUID) -> Contract | None:
    stmt = select(Contract).where(Contract.id == contract_id).options(*_OPTIONS)
    return await db.scalar(stmt.execution_options(populate_existing=True))


async def lock(db: AsyncSession, contract_id: UUID) -> Contract:
    """Milestones are only changed while their contract is locked."""
    stmt = select(Contract).where(Contract.id == contract_id).options(*_OPTIONS)
    stmt = stmt.with_for_update(of=Contract, key_share=True)
    return (await db.scalars(stmt.execution_options(populate_existing=True))).one()


async def list_for_user(
    db: AsyncSession, user_id: UUID, status: ContractStatus | None, page: int, page_size: int
) -> tuple[list[Contract], int]:
    stmt = select(Contract).where(or_(Contract.client_id == user_id, Contract.freelancer_id == user_id))
    if status:
        stmt = stmt.where(Contract.status == status)
    total = await db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = await db.scalars(
        stmt.options(*_OPTIONS).order_by(Contract.created_at.desc(), Contract.id)
        .limit(page_size).offset((page - 1) * page_size)
    )
    return list(rows), total or 0


async def lock_due_soon(db: AsyncSession, now: datetime, until: datetime, limit: int) -> list[Contract]:
    stmt = select(Contract).where(
        Contract.status == ContractStatus.active, Contract.deadline_notified_at.is_(None),
        Contract.deadline > now, Contract.deadline <= until,
    ).options(joinedload(Contract.project)).order_by(Contract.deadline).limit(limit)
    return list(await db.scalars(stmt.with_for_update(of=Contract, key_share=True, skip_locked=True)))
