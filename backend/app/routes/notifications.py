from fastapi import APIRouter

from app.controllers import notifications as c
from app.schemas.common import Page
from app.schemas.notifications import NotificationOut, UnreadCount

router = APIRouter(tags=["notifications"])

router.get("/notifications", response_model=Page[NotificationOut])(c.mine)
router.get("/notifications/unread-count", response_model=UnreadCount)(c.unread_count)
router.post("/notifications/read-all", status_code=204)(c.read_all)
router.post("/notifications/{notification_id}/read", response_model=NotificationOut)(c.read)
