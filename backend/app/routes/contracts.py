from fastapi import APIRouter

from app.controllers import contracts as c
from app.schemas.common import Page
from app.schemas.contracts import ContractOut

router = APIRouter(tags=["contracts"])

router.get("/contracts", response_model=Page[ContractOut])(c.mine)
router.get("/contracts/{contract_id}", response_model=ContractOut)(c.get)
router.post("/contracts/{contract_id}/milestones/{milestone_id}/submit", response_model=ContractOut)(c.submit_milestone)
router.post("/contracts/{contract_id}/milestones/{milestone_id}/approve", response_model=ContractOut)(c.approve_milestone)
router.post("/contracts/{contract_id}/milestones/{milestone_id}/request-changes", response_model=ContractOut)(
    c.request_milestone_changes
)
router.post("/contracts/{contract_id}/submit", response_model=ContractOut)(c.submit)
router.post("/contracts/{contract_id}/complete", response_model=ContractOut)(c.complete)
router.post("/contracts/{contract_id}/request-changes", response_model=ContractOut)(c.request_changes)
