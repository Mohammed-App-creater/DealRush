from datetime import datetime
from typing import Annotated
from uuid import UUID

from pydantic import StringConstraints

from app.models import NegotiationStatus, OfferStatus
from app.schemas.common import In, Money, Out, PlainText, UserMini
from app.schemas.projects import Amount, ProjectRef
from app.schemas.proposals import DeliveryDays


class MessageCreate(In):
    body: Annotated[PlainText, StringConstraints(min_length=1, max_length=2000)]


class OfferCreate(In):
    amount: Amount
    delivery_days: DeliveryDays
    note: Annotated[PlainText, StringConstraints(max_length=1000)] = ""
    is_final: bool = False


class OfferOut(Out):
    id: UUID
    negotiation_id: UUID
    sender_id: UUID
    amount: Money
    delivery_days: int
    note: str
    is_final: bool
    status: OfferStatus
    client_accepted_at: datetime | None
    freelancer_accepted_at: datetime | None
    created_at: datetime


class MessageOut(Out):
    id: UUID
    negotiation_id: UUID
    sender: UserMini
    body: str
    created_at: datetime


class NegotiationSummary(Out):
    id: UUID
    status: NegotiationStatus
    expires_at: datetime
    created_at: datetime
    project: ProjectRef
    client: UserMini
    freelancer: UserMini
    latest_offer: OfferOut | None
    last_message: MessageOut | None


class NegotiationDetail(NegotiationSummary):
    proposal_id: UUID
    budget_min: Money
    budget_max: Money
    proposed_price: Money
    proposed_delivery_days: int
    offers: list[OfferOut]
    messages: list[MessageOut]
    contract_id: UUID | None
