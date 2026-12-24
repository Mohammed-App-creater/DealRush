from decimal import Decimal
from typing import Annotated
from uuid import UUID

from fastapi import Query, Request

from app.controllers.paging import PageNo, PageSize
from app.deps import DB, ClientUser, CurrentUser, OptionalUser, RedisDep, client_ip
from app.models import Category, ProjectStatus
from app.repositories.projects import ProjectFilters
from app.schemas.common import PlainText
from app.schemas.projects import ProjectCreate, ProjectSort, ProjectUpdate, ReportCreate
from app.services import projects

Search = Annotated[PlainText | None, Query(max_length=100)]
Budget = Annotated[Decimal | None, Query(ge=0, le=100_000_000)]


async def search(
    db: DB, redis: RedisDep,
    q: Search = None,
    category: Category | None = None,
    budget_min: Budget = None,
    budget_max: Budget = None,
    skills: Annotated[str | None, Query(max_length=400, description="Comma separated skill slugs; any may match")] = None,
    sort: ProjectSort = "newest", page: PageNo = 1, page_size: PageSize = 12
):
    slugs = sorted({s.strip() for s in (skills or "").split(",") if s.strip()})
    filters = ProjectFilters(q or None, category, budget_min, budget_max, slugs, sort)
    return await projects.search(db, redis, filters, page, page_size)


async def featured(db: DB, redis: RedisDep):
    return await projects.featured(db, redis)


async def stats(db: DB, redis: RedisDep):
    return await projects.stats(db, redis)


async def mine(
    db: DB, user: ClientUser, status: ProjectStatus | None = None, page: PageNo = 1, page_size: PageSize = 12
):
    return await projects.list_mine(db, user, status, page, page_size)


async def create(request: Request, db: DB, redis: RedisDep, user: ClientUser, body: ProjectCreate):
    return await projects.create(db, redis, user, body, client_ip(request))


async def get(project_id: UUID, db: DB, redis: RedisDep, viewer: OptionalUser):
    return await projects.get_detail(db, redis, project_id, viewer)


async def update(project_id: UUID, db: DB, redis: RedisDep, user: ClientUser, body: ProjectUpdate):
    return await projects.update(db, redis, user, project_id, body)


async def publish(project_id: UUID, request: Request, db: DB, redis: RedisDep, user: ClientUser):
    return await projects.publish(db, redis, user, project_id, client_ip(request))


async def cancel(project_id: UUID, request: Request, db: DB, redis: RedisDep, user: ClientUser):
    return await projects.cancel(db, redis, user, project_id, client_ip(request))


async def report(project_id: UUID, request: Request, db: DB, redis: RedisDep, user: CurrentUser, body: ReportCreate):
    return await projects.report(db, redis, user, project_id, body.reason, client_ip(request))
