from uuid import UUID

from app.controllers.paging import PageNo, PageSize
from app.deps import DB, CurrentUser
from app.schemas.notifications import UnreadCount
from app.services import notifications


async def mine(db: DB, user: CurrentUser, unread: bool = False, page: PageNo = 1, page_size: PageSize = 12):
    return await notifications.list_notifications(db, user, unread, page, page_size)


async def unread_count(db: DB, user: CurrentUser):
    return UnreadCount(count=await notifications.unread_count(db, user))


async def read(notification_id: UUID, db: DB, user: CurrentUser):
    return await notifications.mark_read(db, user, notification_id)


async def read_all(db: DB, user: CurrentUser) -> None:
    await notifications.mark_all_read(db, user)
