from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, StringConstraints, model_validator

from app.models import ProjectStatus, ProposalStatus
from app.schemas.common import In, Money, Out, PlainText, UserMini
from app.schemas.projects import Amount

DeliveryDays = Annotated[int, Field(ge=1, le=365)]
CoverLetter = Annotated[PlainText, StringConstraints(min_length=20, max_length=5000)]
ProposalSort = Literal["newest", "price", "delivery"]


class ProposalCreate(In):
    price: Amount
    delivery_days: DeliveryDays
    cover_letter: CoverLetter


class ProposalUpdate(In):
    price: Amount | None = None
    delivery_days: DeliveryDays | None = None
    cover_letter: CoverLetter | None = None

    @model_validator(mode="after")
    def _no_nulls(self):
        if any(getattr(self, name) is None for name in self.model_fields_set):
            raise ValueError("Leave a field out to keep it; null is not allowed")
        return self


class ProposalProject(Out):
    id: UUID
    title: str
    budget_min: Money
    budget_max: Money
    status: ProjectStatus


class ProposalFreelancer(UserMini):
    headline: str
    completed_contracts: int


class ProposalOut(Out):
    id: UUID
    project: ProposalProject
    freelancer: ProposalFreelancer
    price: Money
    delivery_days: int
    cover_letter: str
    status: ProposalStatus
    negotiation_id: UUID | None
    created_at: datetime
    updated_at: datetime
