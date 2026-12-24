from datetime import datetime
from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Notification, NotificationType


async def list_for_user(
    db: AsyncSession, user_id: UUID, unread_only: bool, page: int, page_size: int
) -> tuple[list[Notification], int]:
    stmt = select(Notification).where(Notification.user_id == user_id)
    if unread_only:
        stmt = stmt.where(Notification.read_at.is_(None))
    total = await db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = await db.scalars(
        stmt.order_by(Notification.created_at.desc(), Notification.id).limit(page_size).offset((page - 1) * page_size)
    )
    return list(rows), total or 0


async def unread_count(db: AsyncSession, user_id: UUID) -> int:
    stmt = select(func.count()).where(Notification.user_id == user_id, Notification.read_at.is_(None))
    return await db.scalar(stmt) or 0


async def get(db: AsyncSession, notification_id: UUID, user_id: UUID) -> Notification | None:
    return await db.scalar(
        select(Notification).where(Notification.id == notification_id, Notification.user_id == user_id)
    )


async def has_unread(db: AsyncSession, user_id: UUID, type_: NotificationType, link: str) -> bool:
    return bool(await db.scalar(select(select(Notification.id).where(
        Notification.user_id == user_id, Notification.read_at.is_(None),
        Notification.type == type_, Notification.link == link,
    ).exists())))


async def mark_all_read(db: AsyncSession, user_id: UUID, now: datetime) -> None:
    await db.execute(
        update(Notification).where(Notification.user_id == user_id, Notification.read_at.is_(None)).values(read_at=now)
    )
