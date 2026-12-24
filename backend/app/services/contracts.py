from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import UUID

from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import cache
from app.core.errors import Conflict, NotFound
from app.models import (
    Contract,
    ContractStatus,
    Milestone,
    MilestoneStatus,
    Negotiation,
    NotificationType,
    Offer,
    Project,
    ProjectStatus,
    Role,
    User,
)
from app.repositories import contracts as repo
from app.repositories import projects as projects_repo
from app.schemas.common import Page
from app.schemas.contracts import ContractOut
from app.services import audit
from app.services.notifications import notify
from app.services.projects import invalidate_project_caches

MILESTONES = (("Kickoff and first draft", 30), ("Core delivery", 40), ("Final delivery and handover", 30))


def build_milestones(amount: Decimal, start: datetime, delivery_days: int) -> list[Milestone]:
    """30/40/30 percent. The last one takes the remainder, so the sum is always exactly the agreed price."""
    milestones, left, elapsed = [], amount, 0
    for position, (title, percent) in enumerate(MILESTONES, start=1):
        is_last = position == len(MILESTONES)
        share = left if is_last else (amount * percent / 100).quantize(Decimal("0.01"))
        left -= share
        elapsed += percent
        milestones.append(Milestone(
            title=title, amount=share, position=position, status=MilestoneStatus.pending,
            due_date=start + timedelta(days=delivery_days) * elapsed / 100,
        ))
    return milestones


async def create_from_offer(db: AsyncSession, project: Project, n: Negotiation, offer: Offer, now: datetime) -> Contract:
    """Part of the acceptance transaction in services/negotiations.py; does not commit."""
    contract = Contract(
        project_id=project.id, negotiation_id=n.id, offer_id=offer.id, client_id=n.client_id,
        freelancer_id=n.freelancer_id, agreed_price=offer.amount, delivery_days=offer.delivery_days,
        deadline=now + timedelta(days=offer.delivery_days), status=ContractStatus.active, created_at=now,
        milestones=build_milestones(offer.amount, now, offer.delivery_days),
    )
    db.add(contract)
    await db.flush()
    return contract


async def list_mine(
    db: AsyncSession, user: User, status: ContractStatus | None, page: int, page_size: int
) -> Page[ContractOut]:
    rows, total = await repo.list_for_user(db, user.id, status, page, page_size)
    return Page[ContractOut](
        items=[ContractOut.model_validate(c) for c in rows], total=total, page=page, page_size=page_size
    )


async def get(db: AsyncSession, user: User, contract_id: UUID) -> ContractOut:
    contract = await repo.get(db, contract_id)
    if contract is None or (user.id not in (contract.client_id, contract.freelancer_id) and user.role != Role.admin):
        raise NotFound("Contract not found")
    return ContractOut.model_validate(contract)


async def _lock_as_party(db: AsyncSession, user: User, contract_id: UUID) -> Contract:
    found = await repo.get(db, contract_id)
    if found is None or user.id not in (found.client_id, found.freelancer_id):
        raise NotFound("Contract not found")
    return await repo.lock(db, contract_id)


def _milestone(contract: Contract, milestone_id: UUID, expected: MilestoneStatus) -> Milestone:
    milestone = next((m for m in contract.milestones if m.id == milestone_id), None)
    if milestone is None:
        raise NotFound("Milestone not found")
    if contract.status != ContractStatus.active:
        raise Conflict(f"The contract is {contract.status.value}", "contract_not_active")
    if milestone.status != expected:
        raise Conflict(f"This milestone is {milestone.status.value}", "milestone_wrong_status")
    return milestone


async def _finish(
    db: AsyncSession, user: User, contract: Contract, action: str, title: str, body: str, ip: str | None
) -> ContractOut:
    other = contract.freelancer_id if user.id == contract.client_id else contract.client_id
    notify(db, other, NotificationType.contract_update, title, body, f"/contracts/{contract.id}")
    await audit.record(db, action, actor_id=user.id, resource_type="contract", resource_id=str(contract.id), ip=ip)
    await db.commit()
    return await get(db, user, contract.id)


async def submit_milestone(
    db: AsyncSession, user: User, contract_id: UUID, milestone_id: UUID, ip: str | None
) -> ContractOut:
    contract = await _lock_as_party(db, user, contract_id)
    milestone = _milestone(contract, milestone_id, MilestoneStatus.pending)
    milestone.status, milestone.submitted_at = MilestoneStatus.submitted, datetime.now(UTC)
    return await _finish(
        db, user, contract, "milestone.submitted", "Milestone ready for review",
        f"{milestone.title} on {contract.project.title} is ready for your review.", ip,
    )


async def approve_milestone(
    db: AsyncSession, user: User, contract_id: UUID, milestone_id: UUID, ip: str | None
) -> ContractOut:
    contract = await _lock_as_party(db, user, contract_id)
    milestone = _milestone(contract, milestone_id, MilestoneStatus.submitted)
    milestone.status, milestone.approved_at = MilestoneStatus.approved, datetime.now(UTC)
    return await _finish(
        db, user, contract, "milestone.approved", "Milestone approved",
        f"{milestone.title} on {contract.project.title} was approved.", ip,
    )


async def request_milestone_changes(
    db: AsyncSession, user: User, contract_id: UUID, milestone_id: UUID, ip: str | None
) -> ContractOut:
    contract = await _lock_as_party(db, user, contract_id)
    milestone = _milestone(contract, milestone_id, MilestoneStatus.submitted)
    milestone.status, milestone.submitted_at = MilestoneStatus.pending, None
    return await _finish(
        db, user, contract, "milestone.changes_requested", "Changes requested",
        f"The client asked for changes to {milestone.title} on {contract.project.title}.", ip,
    )


async def submit(db: AsyncSession, user: User, contract_id: UUID, ip: str | None) -> ContractOut:
    contract = await _lock_as_party(db, user, contract_id)
    if contract.status != ContractStatus.active:
        raise Conflict(f"The contract is {contract.status.value}", "contract_not_active")
    if any(m.status != MilestoneStatus.approved for m in contract.milestones):
        raise Conflict("Every milestone has to be approved first", "milestones_not_approved")
    contract.status = ContractStatus.submitted
    return await _finish(
        db, user, contract, "contract.submitted", "Work submitted",
        f"{contract.project.title} is finished and waiting for your confirmation.", ip,
    )


async def request_changes(db: AsyncSession, user: User, contract_id: UUID, ip: str | None) -> ContractOut:
    contract = await _lock_as_party(db, user, contract_id)
    if contract.status != ContractStatus.submitted:
        raise Conflict("The work has not been submitted", "contract_not_submitted")
    contract.status = ContractStatus.active
    return await _finish(
        db, user, contract, "contract.changes_requested", "Changes requested",
        f"The client asked for changes before completing {contract.project.title}.", ip,
    )


async def complete(db: AsyncSession, redis: Redis, user: User, contract_id: UUID, ip: str | None) -> ContractOut:
    found = await repo.get(db, contract_id)
    if found is None or found.client_id != user.id:
        raise NotFound("Contract not found")
    project = await projects_repo.lock(db, found.project_id)  # project first, as everywhere
    assert project is not None
    contract = await repo.lock(db, contract_id)
    if contract.status != ContractStatus.submitted:
        raise Conflict("The work has not been submitted", "contract_not_submitted")
    contract.status, contract.completed_at = ContractStatus.completed, datetime.now(UTC)
    project.status = ProjectStatus.completed
    out = await _finish(
        db, user, contract, "contract.completed", "Contract completed",
        f"{project.title} is complete. ${contract.agreed_price:,.2f} recorded.", ip,
    )
    await invalidate_project_caches(redis)
    await cache.invalidate(redis, "freelancer")  # public profiles show completed contracts
    return out
