import hashlib
import json
from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import UUID

from redis.asyncio import Redis
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import cache, ratelimit
from app.core.errors import AppError, Conflict, Forbidden, NotFound
from app.models import (
    NegotiationStatus,
    NotificationType,
    Project,
    ProjectStatus,
    ProposalStatus,
    Report,
    Role,
    Skill,
    User,
)
from app.repositories import negotiations as negotiations_repo
from app.repositories import projects as repo
from app.repositories import proposals as proposals_repo
from app.schemas.common import Page
from app.schemas.projects import (
    PlatformStats,
    ProjectCreate,
    ProjectDetail,
    ProjectPublic,
    ProjectSummary,
    ProjectUpdate,
    ReportReceipt,
)
from app.services import audit, realtime
from app.services.notifications import notify

FEATURED = 6


def project_summary(project: Project, proposal_count: int) -> ProjectSummary:
    """Needs `client` and `skills` loaded."""
    return ProjectSummary.model_validate({**_fields(project), "proposal_count": proposal_count})


async def project_summaries(db: AsyncSession, projects: Sequence[Project]) -> list[ProjectSummary]:
    """Serialises a page of projects with a single count query. Also used by the administrator's project list."""
    counts = await repo.proposal_counts(db, [p.id for p in projects])
    return [project_summary(p, counts.get(p.id, 0)) for p in projects]


async def invalidate_project_caches(redis: Redis) -> None:
    """After commit, whenever a public project field, a status or a proposal count changed."""
    await cache.invalidate(redis, "projects", "project", "stats")


def _fields(project: Project) -> dict:
    names = set(ProjectPublic.model_fields) - {"proposal_count"}
    return {name: getattr(project, name) for name in names}


async def _public(db: AsyncSession, project_id: UUID) -> dict:
    project = await repo.get(db, project_id)
    if project is None:
        raise NotFound("Project not found")
    counts = await repo.proposal_counts(db, [project_id])
    data = {**_fields(project), "proposal_count": counts.get(project_id, 0)}
    return ProjectPublic.model_validate(data).model_dump(mode="json")


async def search(db: AsyncSession, redis: Redis, filters: repo.ProjectFilters, page: int, page_size: int) -> dict:
    key = json.dumps([vars(filters), page, page_size], sort_keys=True, default=str)

    async def load() -> dict:
        rows, total = await repo.search_open(db, filters, page, page_size)
        items = [s.model_dump(mode="json") for s in await project_summaries(db, rows)]
        return {"items": items, "total": total, "page": page, "page_size": page_size}

    # Hashed: the search text is user input and must not shape or bloat Redis keys.
    return await cache.cached(redis, "projects", f"list:{hashlib.sha256(key.encode()).hexdigest()}", load)


async def featured(db: AsyncSession, redis: Redis) -> list[dict]:
    async def load() -> list[dict]:
        return [s.model_dump(mode="json") for s in await project_summaries(db, await repo.featured(db, FEATURED))]

    return await cache.cached(redis, "projects", "featured", load)


async def stats(db: AsyncSession, redis: Redis) -> dict:
    async def load() -> dict:
        return PlatformStats.model_validate(await repo.platform_stats(db)).model_dump(mode="json")

    return await cache.cached(redis, "stats", "platform", load)


async def list_mine(
    db: AsyncSession, user: User, status: ProjectStatus | None, page: int, page_size: int
) -> Page[ProjectSummary]:
    rows, total = await repo.list_for_client(db, user.id, status, page, page_size)
    return Page[ProjectSummary](
        items=await project_summaries(db, rows), total=total, page=page, page_size=page_size
    )


async def get_detail(db: AsyncSession, redis: Redis, project_id: UUID, viewer: User | None) -> ProjectDetail:
    async def load() -> dict:
        return await _public(db, project_id)

    # The shared part comes from the cache; who may see it and the viewer's own fields are worked out every time.
    public = await cache.cached(redis, "project", str(project_id), load)
    is_owner = viewer is not None and str(viewer.id) == public["client"]["id"]
    my_proposal_id = contract_id = None
    if viewer is not None:
        if viewer.role == Role.freelancer:
            my_proposal_id = await proposals_repo.id_for(db, project_id, viewer.id)
        contract_id = await repo.contract_id_for_party(db, project_id, viewer.id)
    is_admin = viewer is not None and viewer.role == Role.admin
    if public["status"] != ProjectStatus.open and not (is_owner or my_proposal_id or is_admin):
        raise NotFound("Project not found")
    return ProjectDetail(**public, is_owner=is_owner, my_proposal_id=my_proposal_id, contract_id=contract_id)


async def _skills(db: AsyncSession, ids: list[UUID]) -> list[Skill]:
    unique = set(ids)
    skills = await repo.skills_by_ids(db, unique)
    if len(skills) != len(unique):
        raise AppError("One or more skills do not exist", code="unknown_skill")
    return skills


async def create(db: AsyncSession, redis: Redis, user: User, data: ProjectCreate, ip: str | None) -> ProjectDetail:
    project = Project(
        client_id=user.id, skills=await _skills(db, data.skill_ids),
        **data.model_dump(exclude={"skill_ids", "status"}), status=ProjectStatus(data.status),
    )
    db.add(project)
    await db.flush()
    await audit.record(
        db, "project.created", actor_id=user.id, resource_type="project", resource_id=str(project.id), ip=ip,
        status=data.status,
    )
    await db.commit()
    await invalidate_project_caches(redis)
    return await get_detail(db, redis, project.id, user)


async def _lock_owned(db: AsyncSession, user: User, project_id: UUID) -> Project:
    project = await repo.lock(db, project_id)
    if project is None or project.client_id != user.id:
        raise NotFound("Project not found")
    return project


async def update(db: AsyncSession, redis: Redis, user: User, project_id: UUID, data: ProjectUpdate) -> ProjectDetail:
    project = await _lock_owned(db, user, project_id)
    if project.status not in (ProjectStatus.draft, ProjectStatus.open):
        raise Conflict("Only draft or open projects can be edited", "project_not_editable")
    changes = data.model_dump(exclude_unset=True, exclude={"skill_ids"})
    # Compared by value: a form that sends every field back unchanged is not an attempt to move the goalposts.
    frozen = [f for f in ("budget_min", "budget_max", "category") if f in changes and changes[f] != getattr(project, f)]
    if frozen and await repo.has_proposals(db, project_id):
        raise Conflict("Budget and category cannot change once proposals exist", "project_terms_frozen")
    if changes.get("budget_max", project.budget_max) < changes.get("budget_min", project.budget_min):
        raise AppError("The maximum budget must be at least the minimum budget", code="invalid_budget")
    skills = await _skills(db, data.skill_ids) if data.skill_ids is not None else None
    for name, value in changes.items():
        setattr(project, name, value)
    if skills is not None:
        await db.refresh(project, ["skills"])
        project.skills = skills
    await db.commit()
    await invalidate_project_caches(redis)
    return await get_detail(db, redis, project_id, user)


async def publish(db: AsyncSession, redis: Redis, user: User, project_id: UUID, ip: str | None) -> ProjectDetail:
    project = await _lock_owned(db, user, project_id)
    if project.status != ProjectStatus.draft:
        raise Conflict("Only a draft can be published", "project_not_draft")
    if project.deadline <= datetime.now(UTC):
        raise Conflict("Move the deadline into the future before publishing", "deadline_passed")
    project.status = ProjectStatus.open
    await audit.record(
        db, "project.published", actor_id=user.id, resource_type="project", resource_id=str(project_id), ip=ip
    )
    await db.commit()
    await invalidate_project_caches(redis)
    return await get_detail(db, redis, project_id, user)


async def cancel(db: AsyncSession, redis: Redis, user: User, project_id: UUID, ip: str | None) -> ProjectDetail:
    from app.services import negotiations  # imports this module

    project = await _lock_owned(db, user, project_id)
    if project.status not in (ProjectStatus.draft, ProjectStatus.open):
        raise Conflict("Only a project without a contract can be cancelled", "project_not_cancellable")
    project.status = ProjectStatus.cancelled
    events: realtime.Events = []
    for negotiation in await negotiations_repo.lock_active(db, project_id):
        await negotiations.end(db, negotiation, NegotiationStatus.cancelled, events)
    for proposal in await proposals_repo.lock_undecided(db, project_id):
        # Not back to "submitted": nothing can come of a proposal on a cancelled project.
        proposal.status = ProposalStatus.rejected
        notify(
            db, proposal.freelancer_id, NotificationType.proposal_rejected, "Project cancelled",
            f"{project.title} was cancelled by the client.", f"/projects/{project_id}",
        )
    await audit.record(
        db, "project.cancelled", actor_id=user.id, resource_type="project", resource_id=str(project_id), ip=ip
    )
    await db.commit()
    await invalidate_project_caches(redis)
    await realtime.publish(redis, events)
    return await get_detail(db, redis, project_id, user)


async def report(
    db: AsyncSession, redis: Redis, user: User, project_id: UUID, reason: str, ip: str | None
) -> ReportReceipt:
    await ratelimit.hit(redis, "report", str(user.id))
    detail = await get_detail(db, redis, project_id, user)
    if detail.is_owner:
        raise Forbidden("You cannot report your own project")
    entry = Report(project_id=project_id, reporter_id=user.id, reason=reason)
    db.add(entry)
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise Conflict("You have already reported this project", "already_reported") from exc
    await audit.record(
        db, "project.reported", actor_id=user.id, resource_type="project", resource_id=str(project_id), ip=ip
    )
    await db.commit()
    return ReportReceipt.model_validate(entry)
