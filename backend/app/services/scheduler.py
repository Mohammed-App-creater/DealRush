import asyncio
import logging
from contextlib import suppress
from datetime import UTC, datetime, timedelta

from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import db as db_core
from app.core import redis as redis_core
from app.models import NotificationType
from app.repositories import contracts as contracts_repo
from app.repositories import negotiations as negotiations_repo
from app.services import negotiations
from app.services.notifications import notify

log = logging.getLogger(__name__)

INTERVAL_SECONDS = 15
DEADLINE_NOTICE = timedelta(hours=48)
BATCH = 100


async def expire_negotiations(db: AsyncSession, redis: Redis) -> int:
    ids = await negotiations_repo.overdue_ids(db, datetime.now(UTC), BATCH)
    expired = 0
    for negotiation_id in ids:  # one transaction each, so locks are short and one failure does not hold up the rest
        try:
            expired += await negotiations.expire_if_overdue(db, redis, negotiation_id)
        except Exception:
            log.exception("Could not expire negotiation %s", negotiation_id)
            await db.rollback()
    return expired


async def notify_deadlines(db: AsyncSession) -> int:
    now = datetime.now(UTC)
    contracts = await contracts_repo.lock_due_soon(db, now, now + DEADLINE_NOTICE, BATCH)
    for contract in contracts:
        contract.deadline_notified_at = now
        for party in (contract.client_id, contract.freelancer_id):
            notify(
                db, party, NotificationType.deadline_approaching, "Deadline approaching",
                f"{contract.project.title} is due on {contract.deadline.astimezone(UTC):%d %b %Y}.", f"/contracts/{contract.id}",
            )
    await db.commit()
    return len(contracts)


async def sweep(db: AsyncSession, redis: Redis) -> None:
    # The Redis lock only saves work when several workers run. Correctness comes from the row locks underneath.
    if await redis.set("lock:sweep", "1", nx=True, ex=INTERVAL_SECONDS - 1):
        await expire_negotiations(db, redis)
        await notify_deadlines(db)


async def run(stop_event: asyncio.Event) -> None:
    while not stop_event.is_set():
        try:
            async with db_core.SessionLocal() as db:
                await sweep(db, redis_core.redis_client)
        except Exception:  # the loop must outlive any single failure
            log.exception("Background sweep failed")
        with suppress(TimeoutError):
            await asyncio.wait_for(stop_event.wait(), INTERVAL_SECONDS)
