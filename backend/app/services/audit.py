"""Append-only audit trail. Never pass tokens, passwords or message bodies as detail."""
import logging
from typing import Any
from uuid import UUID

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import SessionLocal
from app.models import AuditLog, Severity

log = logging.getLogger("dealrush.audit")


async def record(
    db: AsyncSession, action: str, *, actor_id: UUID | None = None, resource_type: str | None = None,
    resource_id: object = None, ip: str | None = None, severity: Severity = Severity.info, **detail: Any,
) -> None:
    """Add an entry to the caller's transaction: it exists only if the audited change is committed."""
    db.add(AuditLog(
        actor_id=actor_id, action=action, resource_type=resource_type,
        resource_id=None if resource_id is None else str(resource_id)[:64], ip=ip, severity=severity, detail=detail,
    ))


async def record_now(action: str, **kwargs: Any) -> None:
    """Commit in its own session, for security events whose request fails and rolls back."""
    try:
        async with SessionLocal() as db:
            await record(db, action, **kwargs)
            await db.commit()
    except (SQLAlchemyError, OSError):
        # The denial itself must still reach the client when the database is down.
        log.exception("audit_write_failed", extra={"action": action})
