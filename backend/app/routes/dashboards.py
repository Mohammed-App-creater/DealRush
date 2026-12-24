from fastapi import APIRouter

from app.controllers import dashboards as c
from app.schemas.dashboards import ClientDashboard, FreelancerDashboard

router = APIRouter(tags=["dashboards"])

router.get("/dashboard/client", response_model=ClientDashboard)(c.client)
router.get("/dashboard/freelancer", response_model=FreelancerDashboard)(c.freelancer)
