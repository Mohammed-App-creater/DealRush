from fastapi import APIRouter

from app.controllers import auth as c
from app.schemas.users import SessionOut

router = APIRouter(prefix="/auth", tags=["auth"])

router.get("/login", status_code=302, response_model=None)(c.login)
router.get("/callback", status_code=302, response_model=None)(c.callback)
router.post("/logout", status_code=204, response_model=None)(c.logout)
router.get("/sessions", response_model=list[SessionOut])(c.list_sessions)
router.delete("/sessions", status_code=204)(c.revoke_other_sessions)
router.delete("/sessions/{session_id}", status_code=204)(c.revoke_session)

# Mounted at /api/internal, which Nginx does not expose.
internal = APIRouter()
internal.get("/login-throttle", response_model=None)(c.login_throttle)
