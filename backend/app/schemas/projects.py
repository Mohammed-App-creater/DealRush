from datetime import UTC, datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AfterValidator, Field, StringConstraints, model_validator

from app.models import Category, ProjectStatus, ReportStatus
from app.schemas.common import In, Money, Out, PlainText, SkillOut, UserMini


def _future_utc(value: datetime) -> datetime:
    """A bare date or naive datetime from a form is read as UTC."""
    value = value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)
    if value <= datetime.now(UTC):
        raise ValueError("The deadline must be in the future")
    return value


Amount = Annotated[Decimal, Field(ge=1, le=10_000_000, decimal_places=2)]
FutureDatetime = Annotated[datetime, AfterValidator(_future_utc)]
Title = Annotated[PlainText, StringConstraints(min_length=5, max_length=160)]
Summary = Annotated[PlainText, StringConstraints(min_length=10, max_length=300)]
Description = Annotated[PlainText, StringConstraints(min_length=20, max_length=10_000)]
SkillIds = Annotated[list[UUID], Field(max_length=12)]
ProjectSort = Literal["newest", "budget_high", "budget_low"]


class ProjectCreate(In):
    title: Title
    summary: Summary
    description: Description
    category: Category
    budget_min: Amount
    budget_max: Amount
    deadline: FutureDatetime
    skill_ids: SkillIds = []
    status: Literal["draft", "open"] = "open"

    @model_validator(mode="after")
    def _range(self):
        if self.budget_max < self.budget_min:
            raise ValueError("The maximum budget must be at least the minimum budget")
        return self


class ProjectUpdate(In):
    title: Title | None = None
    summary: Summary | None = None
    description: Description | None = None
    category: Category | None = None
    budget_min: Amount | None = None
    budget_max: Amount | None = None
    deadline: FutureDatetime | None = None
    skill_ids: SkillIds | None = None

    @model_validator(mode="after")
    def _no_nulls(self):
        if any(getattr(self, name) is None for name in self.model_fields_set):
            raise ValueError("Leave a field out to keep it; null is not allowed")
        return self


class ReportCreate(In):
    reason: Annotated[PlainText, StringConstraints(min_length=10, max_length=1000)]


class ReportReceipt(Out):
    id: UUID
    status: ReportStatus
    created_at: datetime


class ProjectSummary(Out):
    id: UUID
    title: str
    summary: str
    category: Category
    budget_min: Money
    budget_max: Money
    deadline: datetime
    status: ProjectStatus
    skills: list[SkillOut]
    proposal_count: int
    created_at: datetime
    client: UserMini


class ProjectPublic(ProjectSummary):
    """What may be cached: identical for every viewer."""

    description: str


class ProjectDetail(ProjectPublic):
    is_owner: bool
    my_proposal_id: UUID | None
    contract_id: UUID | None


class ProjectRef(Out):
    id: UUID
    title: str


class CategoryCount(Out):
    category: Category
    open_projects: int


class PlatformStats(Out):
    open_projects: int
    freelancers: int
    contracts_completed: int
    value_negotiated: Money
    categories: list[CategoryCount]
