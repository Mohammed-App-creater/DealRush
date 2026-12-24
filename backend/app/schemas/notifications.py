from datetime import datetime
from uuid import UUID

from app.models import NotificationType
from app.schemas.common import Out


class NotificationOut(Out):
    id: UUID
    type: NotificationType
    title: str
    body: str
    link: str
    read_at: datetime | None
    created_at: datetime


class UnreadCount(Out):
    count: int
