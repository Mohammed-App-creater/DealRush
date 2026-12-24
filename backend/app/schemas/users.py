from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AfterValidator, AnyHttpUrl, BeforeValidator, Field, StringConstraints, TypeAdapter, ValidationError

from app.models import Role, UserStatus
from app.schemas.common import In, Money, Out, PlainText, SkillOut, UserMini

_HTTP_URL = TypeAdapter(AnyHttpUrl)


def _http_url(value: str) -> str:
    """Rendered as a link on public pages, so javascript: and friends must never get in."""
    try:
        url = _HTTP_URL.validate_python(value)
    except ValidationError:
        raise ValueError("Enter a full address starting with http:// or https://") from None
    if url.username or url.password:
        raise ValueError("The address must not contain credentials")
    return str(url)


def _blank_to_none(value: object) -> object:
    return None if isinstance(value, str) and not value.strip() else value


HttpUrl = Annotated[PlainText, StringConstraints(max_length=400), AfterValidator(_http_url), StringConstraints(max_length=500)]
OptionalUrl = Annotated[HttpUrl | None, BeforeValidator(_blank_to_none)]
Location = Annotated[Annotated[PlainText, StringConstraints(max_length=120)] | None, BeforeValidator(_blank_to_none)]
DisplayName = Annotated[PlainText, StringConstraints(min_length=2, max_length=80)]
Bio = Annotated[PlainText, StringConstraints(max_length=5000)]


class MeOut(UserMini):
    email: str
    role: Role | None
    status: UserStatus
    created_at: datetime


class SessionOut(Out):
    id: UUID
    created_at: datetime
    last_seen_at: datetime
    ip: str
    user_agent: str
    current: bool


class OnboardingIn(In):
    role: Literal["client", "freelancer"]
    display_name: DisplayName


class MeUpdate(In):
    display_name: DisplayName | None = None


class FreelancerProfileIn(In):
    headline: Annotated[PlainText, StringConstraints(max_length=160)] = ""
    bio: Bio = ""
    hourly_rate: Annotated[Decimal, Field(ge=1, le=10_000, decimal_places=2)] | None = None
    location: Location = None
    portfolio_url: OptionalUrl = None
    skill_ids: Annotated[list[UUID], Field(max_length=20)] = []


class ClientProfileIn(In):
    company_name: Annotated[PlainText, StringConstraints(max_length=160)] = ""
    bio: Bio = ""
    location: Location = None
    website: OptionalUrl = None


class FreelancerProfileOut(Out):
    user: UserMini
    headline: str
    bio: str
    hourly_rate: Money | None
    location: str | None
    portfolio_url: str | None
    skills: list[SkillOut]
    completed_contracts: int
    member_since: datetime


class ClientProfileOut(Out):
    user: UserMini
    company_name: str
    bio: str
    location: str | None
    website: str | None
    member_since: datetime
