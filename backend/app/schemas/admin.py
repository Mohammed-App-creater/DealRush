from datetime import datetime
from typing import Any
from uuid import UUID

from app.models import ProjectStatus, ReportStatus, Severity
from app.schemas.common import Out, UserMini
from app.schemas.dashboards import ChartPoint
from app.schemas.users import MeOut


class AdminUserOut(MeOut):
    last_login_at: datetime | None


class ReportProject(Out):
    id: UUID
    title: str
    status: ProjectStatus


class ReportOut(Out):
    id: UUID
    project: ReportProject
    reporter: UserMini
    reason: str
    status: ReportStatus
    created_at: datetime


class AuditLogOut(Out):
    id: UUID
    actor: UserMini | None
    action: str
    resource_type: str | None
    resource_id: str | None
    ip: str | None
    severity: Severity
    detail: dict[str, Any]
    created_at: datetime


class AdminDashboardOut(Out):
    total_users: int
    total_projects: int
    active_negotiations: int
    completed_contracts: int
    suspended_users: int
    security_events: int
    signups_by_day: list[ChartPoint]
    projects_by_category: list[ChartPoint]
    recent_activity: list[AuditLogOut]
