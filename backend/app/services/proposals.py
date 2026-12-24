from collections.abc import Sequence
from uuid import UUID

from redis.asyncio import Redis
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import ratelimit
from app.core.errors import Conflict, NotFound
from app.models import NotificationType, Project, ProjectStatus, Proposal, ProposalStatus, Role, User
from app.repositories import projects as projects_repo
from app.repositories import proposals as repo
from app.schemas.common import Page
from app.schemas.proposals import ProposalCreate, ProposalFreelancer, ProposalOut, ProposalProject, ProposalUpdate
from app.services import audit
from app.services.notifications import notify
from app.services.projects import invalidate_project_caches


async def serialise(db: AsyncSession, proposals: Sequence[Proposal]) -> list[ProposalOut]:
    """Needs `project` and `freelancer` loaded. Three queries whatever the page size."""
    if not proposals:
        return []
    freelancers = {p.freelancer_id for p in proposals}
    headlines = await repo.headlines(db, freelancers)
    completed = await repo.completed_contracts(db, freelancers)
    negotiations = await repo.negotiation_ids(db, [p.id for p in proposals])
    return [
        ProposalOut(
            id=p.id,
            project=ProposalProject.model_validate(p.project),
            freelancer=ProposalFreelancer(
                id=p.freelancer.id, display_name=p.freelancer.display_name, avatar_url=p.freelancer.avatar_url,
                headline=headlines.get(p.freelancer_id, ""), completed_contracts=completed.get(p.freelancer_id, 0),
            ),
            price=p.price, delivery_days=p.delivery_days, cover_letter=p.cover_letter, status=p.status,
            negotiation_id=negotiations.get(p.id), created_at=p.created_at, updated_at=p.updated_at,
        )
        for p in proposals
    ]


async def _reload(db: AsyncSession, proposal_id: UUID) -> ProposalOut:
    proposal = await repo.get(db, proposal_id)
    assert proposal is not None
    return (await serialise(db, [proposal]))[0]


async def submit(
    db: AsyncSession, redis: Redis, user: User, project_id: UUID, data: ProposalCreate, ip: str | None
) -> ProposalOut:
    await ratelimit.hit(redis, "proposal", str(user.id))
    # Locked so the project cannot be cancelled, awarded or repriced while the proposal is being added.
    project = await projects_repo.lock(db, project_id)
    mine = await repo.id_for(db, project_id, user.id) if project else None
    if project is None or (project.status != ProjectStatus.open and mine is None):
        raise NotFound("Project not found")
    if mine:
        raise Conflict("You have already sent a proposal for this project", "already_proposed")
    proposal = Proposal(project_id=project_id, freelancer_id=user.id, **data.model_dump())
    db.add(proposal)
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise Conflict("You have already sent a proposal for this project", "already_proposed") from exc
    notify(
        db, project.client_id, NotificationType.new_proposal, "New proposal",
        f"{user.display_name} offered ${data.price:,.2f} in {data.delivery_days} days for {project.title}.",
        f"/projects/{project_id}/proposals",
    )
    await audit.record(
        db, "proposal.submitted", actor_id=user.id, resource_type="proposal", resource_id=str(proposal.id), ip=ip
    )
    await db.commit()
    await invalidate_project_caches(redis)
    return await _reload(db, proposal.id)


async def list_for_project(
    db: AsyncSession, user: User, project_id: UUID, sort: str, page: int, page_size: int
) -> Page[ProposalOut]:
    project = await db.get(Project, project_id)
    if project is None or (project.client_id != user.id and user.role != Role.admin):
        raise NotFound("Project not found")
    rows, total = await repo.list_for_project(db, project_id, sort, page, page_size)
    return Page[ProposalOut](items=await serialise(db, rows), total=total, page=page, page_size=page_size)


async def list_mine(
    db: AsyncSession, user: User, status: ProposalStatus | None, page: int, page_size: int
) -> Page[ProposalOut]:
    rows, total = await repo.list_for_freelancer(db, user.id, status, page, page_size)
    return Page[ProposalOut](items=await serialise(db, rows), total=total, page=page, page_size=page_size)


async def get(db: AsyncSession, user: User, proposal_id: UUID) -> ProposalOut:
    proposal = await repo.get(db, proposal_id)
    if proposal is None or not (
        user.id in (proposal.freelancer_id, proposal.project.client_id) or user.role == Role.admin
    ):
        raise NotFound("Proposal not found")
    return (await serialise(db, [proposal]))[0]


async def lock_owned(db: AsyncSession, proposal_id: UUID, *, freelancer: User | None = None, client: User | None = None):
    """Locks project, then proposal. Exactly one of the parties is given; anybody else sees 404."""
    proposal = await repo.get(db, proposal_id)
    if proposal is None or (freelancer and proposal.freelancer_id != freelancer.id) or (
        client and proposal.project.client_id != client.id
    ):
        raise NotFound("Proposal not found")
    project = await projects_repo.lock(db, proposal.project_id)
    assert project is not None
    return project, await repo.lock(db, proposal_id)


def _require_submitted(proposal: Proposal) -> None:
    if proposal.status != ProposalStatus.submitted:
        raise Conflict(f"This proposal is already {proposal.status.value}", "proposal_not_submitted")


async def update(db: AsyncSession, user: User, proposal_id: UUID, data: ProposalUpdate) -> ProposalOut:
    project, proposal = await lock_owned(db, proposal_id, freelancer=user)
    _require_submitted(proposal)
    if project.status != ProjectStatus.open:
        raise Conflict("The project is no longer open", "project_not_open")
    for name, value in data.model_dump(exclude_unset=True).items():
        setattr(proposal, name, value)
    await db.commit()
    return await _reload(db, proposal_id)


async def withdraw(db: AsyncSession, redis: Redis, user: User, proposal_id: UUID, ip: str | None) -> ProposalOut:
    _, proposal = await lock_owned(db, proposal_id, freelancer=user)
    _require_submitted(proposal)
    proposal.status = ProposalStatus.withdrawn
    await audit.record(
        db, "proposal.withdrawn", actor_id=user.id, resource_type="proposal", resource_id=str(proposal_id), ip=ip
    )
    await db.commit()
    await invalidate_project_caches(redis)
    return await _reload(db, proposal_id)


async def reject(db: AsyncSession, user: User, proposal_id: UUID, ip: str | None) -> ProposalOut:
    project, proposal = await lock_owned(db, proposal_id, client=user)
    _require_submitted(proposal)
    proposal.status = ProposalStatus.rejected
    notify(
        db, proposal.freelancer_id, NotificationType.proposal_rejected, "Proposal declined",
        f"Your proposal for {project.title} was not selected.", f"/projects/{project.id}",
    )
    await audit.record(
        db, "proposal.rejected", actor_id=user.id, resource_type="proposal", resource_id=str(proposal_id), ip=ip
    )
    await db.commit()
    return await _reload(db, proposal_id)
