from fastapi import APIRouter

from app.controllers import negotiations as c
from app.schemas.common import Page
from app.schemas.negotiations import MessageOut, NegotiationDetail, NegotiationSummary, OfferOut

router = APIRouter(tags=["negotiations"])

router.get("/negotiations", response_model=Page[NegotiationSummary])(c.mine)
router.get("/negotiations/{negotiation_id}", response_model=NegotiationDetail)(c.get)
router.post("/negotiations/{negotiation_id}/messages", response_model=MessageOut, status_code=201)(c.send_message)
router.post("/negotiations/{negotiation_id}/offers", response_model=OfferOut, status_code=201)(c.make_offer)
router.post("/negotiations/{negotiation_id}/offers/{offer_id}/accept", response_model=NegotiationDetail)(c.accept_offer)
router.post("/negotiations/{negotiation_id}/offers/{offer_id}/reject", response_model=NegotiationDetail)(c.reject_offer)
router.post("/negotiations/{negotiation_id}/leave", response_model=NegotiationDetail)(c.leave)
router.websocket("/ws/negotiations/{negotiation_id}")(c.room)
