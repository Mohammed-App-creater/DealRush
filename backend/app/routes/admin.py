from fastapi import APIRouter

from app.controllers import admin as c
from app.schemas.admin import AdminDashboardOut, AdminUserOut, AuditLogOut, ReportOut
from app.schemas.common import Page
from app.schemas.projects import ProjectSummary

# Every controller asks for AdminUser itself; tests/test_rbac.py walks all of these routes.
router = APIRouter(prefix="/admin", tags=["admin"])

router.get("/dashboard", response_model=AdminDashboardOut)(c.dashboard)
router.get("/users", response_model=Page[AdminUserOut])(c.users)
router.post("/users/{user_id}/suspend", response_model=AdminUserOut)(c.suspend)
router.post("/users/{user_id}/activate", response_model=AdminUserOut)(c.activate)
router.get("/projects", response_model=Page[ProjectSummary])(c.projects)
router.post("/projects/{project_id}/remove", response_model=ProjectSummary)(c.remove_project)
router.post("/projects/{project_id}/restore", response_model=ProjectSummary)(c.restore_project)
router.get("/reports", response_model=Page[ReportOut])(c.reports)
router.post("/reports/{report_id}/resolve", response_model=ReportOut)(c.resolve_report)
router.post("/reports/{report_id}/dismiss", response_model=ReportOut)(c.dismiss_report)
router.get("/audit-logs", response_model=Page[AuditLogOut])(c.audit_logs)
