from typing import Annotated
from uuid import UUID

from fastapi import Query, Request

from app.controllers.paging import PageNo, PageSize
from app.deps import DB, AdminUser, RedisDep, client_ip
from app.models import ProjectStatus, ReportStatus, Role, Severity, UserStatus
from app.repositories import admin as repo
from app.services import admin

Search = Annotated[str | None, Query(max_length=100)]


def _page(result: tuple[list, int], page: int, page_size: int) -> dict:
    items, total = result
    return {"items": items, "total": total, "page": page, "page_size": page_size}


async def dashboard(db: DB, _: AdminUser):
    return await admin.dashboard(db)


async def users(
    db: DB, _: AdminUser, q: Search = None, role: Role | None = None, status: UserStatus | None = None,
    page: PageNo = 1, page_size: PageSize = 12,
):
    return _page(await repo.users(db, (q or "").strip() or None, role, status, page, page_size), page, page_size)


async def suspend(user_id: UUID, request: Request, db: DB, redis: RedisDep, user: AdminUser):
    return await admin.suspend(db, redis, user, user_id, client_ip(request))


async def activate(user_id: UUID, request: Request, db: DB, redis: RedisDep, user: AdminUser):
    return await admin.activate(db, redis, user, user_id, client_ip(request))


async def projects(
    db: DB, _: AdminUser, q: Search = None, status: ProjectStatus | None = None, page: PageNo = 1, page_size: PageSize = 12
):
    return _page(await admin.list_projects(db, (q or "").strip() or None, status, page, page_size), page, page_size)


async def remove_project(project_id: UUID, request: Request, db: DB, redis: RedisDep, user: AdminUser):
    return await admin.remove_project(db, redis, user, project_id, client_ip(request))


async def restore_project(project_id: UUID, request: Request, db: DB, redis: RedisDep, user: AdminUser):
    return await admin.restore_project(db, redis, user, project_id, client_ip(request))


async def reports(db: DB, _: AdminUser, status: ReportStatus | None = None, page: PageNo = 1, page_size: PageSize = 12):
    return _page(await repo.reports(db, status, page, page_size), page, page_size)


async def resolve_report(report_id: UUID, request: Request, db: DB, user: AdminUser):
    return await admin.close_report(db, user, report_id, ReportStatus.resolved, client_ip(request))


async def dismiss_report(report_id: UUID, request: Request, db: DB, user: AdminUser):
    return await admin.close_report(db, user, report_id, ReportStatus.dismissed, client_ip(request))


async def audit_logs(
    db: DB, _: AdminUser, action: Annotated[str | None, Query(max_length=80, description="Exact action or prefix, e.g. auth.")] = None,
    severity: Severity | None = None, page: PageNo = 1, page_size: PageSize = 12,
):
    return _page(await repo.audit_logs(db, action or None, severity, page, page_size), page, page_size)
