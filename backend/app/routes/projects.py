from fastapi import APIRouter

from app.controllers import projects as c
from app.schemas.common import Page
from app.schemas.projects import PlatformStats, ProjectDetail, ProjectSummary, ReportReceipt

router = APIRouter(tags=["projects"])

router.get("/stats", response_model=PlatformStats)(c.stats)
router.get("/projects", response_model=Page[ProjectSummary])(c.search)
router.post("/projects", response_model=ProjectDetail, status_code=201)(c.create)
# Fixed paths before /projects/{project_id}, which would otherwise swallow them.
router.get("/projects/featured", response_model=list[ProjectSummary])(c.featured)
router.get("/projects/mine", response_model=Page[ProjectSummary])(c.mine)
router.get("/projects/{project_id}", response_model=ProjectDetail)(c.get)
router.patch("/projects/{project_id}", response_model=ProjectDetail)(c.update)
router.post("/projects/{project_id}/publish", response_model=ProjectDetail)(c.publish)
router.post("/projects/{project_id}/cancel", response_model=ProjectDetail)(c.cancel)
router.post("/projects/{project_id}/report", response_model=ReportReceipt, status_code=201)(c.report)
