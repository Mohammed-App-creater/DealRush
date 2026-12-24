from fastapi import APIRouter

from app.controllers import proposals as c
from app.schemas.common import Page
from app.schemas.negotiations import NegotiationDetail
from app.schemas.proposals import ProposalOut

router = APIRouter(tags=["proposals"])

router.post("/projects/{project_id}/proposals", response_model=ProposalOut, status_code=201)(c.submit)
router.get("/projects/{project_id}/proposals", response_model=Page[ProposalOut])(c.list_for_project)
router.get("/proposals/mine", response_model=Page[ProposalOut])(c.mine)
router.get("/proposals/{proposal_id}", response_model=ProposalOut)(c.get)
router.patch("/proposals/{proposal_id}", response_model=ProposalOut)(c.update)
router.post("/proposals/{proposal_id}/withdraw", response_model=ProposalOut)(c.withdraw)
router.post("/proposals/{proposal_id}/reject", response_model=ProposalOut)(c.reject)
router.post("/proposals/{proposal_id}/invite", response_model=NegotiationDetail)(c.invite)
router.post("/proposals/{proposal_id}/accept", response_model=NegotiationDetail)(c.accept)
