from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import NotFound
from app.models import Notification, NotificationType, User
from app.repositories import notifications as repo
from app.schemas.common import Page
from app.schemas.notifications import NotificationOut


def notify(db: AsyncSession, user_id: UUID, type_: NotificationType, title: str, body: str = "", link: str = "") -> None:
    """Joins the caller's transaction, so a notification exists only if the event it reports was committed."""
    db.add(Notification(
        user_id=user_id, type=type_, title=title[:160], body=body[:500], link=link, created_at=datetime.now(UTC)
    ))


async def list_notifications(
    db: AsyncSession, user: User, unread_only: bool, page: int, page_size: int
) -> Page[NotificationOut]:
    rows, total = await repo.list_for_user(db, user.id, unread_only, page, page_size)
    return Page[NotificationOut](
        items=[NotificationOut.model_validate(n) for n in rows], total=total, page=page, page_size=page_size
    )


async def unread_count(db: AsyncSession, user: User) -> int:
    return await repo.unread_count(db, user.id)


async def mark_read(db: AsyncSession, user: User, notification_id: UUID) -> NotificationOut:
    notification = await repo.get(db, notification_id, user.id)
    if notification is None:
        raise NotFound("Notification not found")
    if notification.read_at is None:
        notification.read_at = datetime.now(UTC)
        await db.commit()
    return NotificationOut.model_validate(notification)


async def mark_all_read(db: AsyncSession, user: User) -> None:
    await repo.mark_all_read(db, user.id, datetime.now(UTC))
    await db.commit()
