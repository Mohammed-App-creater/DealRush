from datetime import datetime
from decimal import Decimal
from typing import Annotated, Generic, TypeVar
from uuid import UUID

from pydantic import AfterValidator, BaseModel, ConfigDict, PlainSerializer, StringConstraints

T = TypeVar("T")
Money = Annotated[Decimal, PlainSerializer(float, return_type=float, when_used="json")]


def _plain_text(value: str) -> str:
    """User text is stored verbatim and escaped on output by React; only control characters are refused."""
    if any(ord(c) < 32 and c not in "\n\r\t" for c in value):
        raise ValueError("Control characters are not allowed")
    return value


PlainText = Annotated[str, StringConstraints(strip_whitespace=True), AfterValidator(_plain_text)]


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class In(BaseModel):
    """Request bodies reject unknown fields, which blocks mass assignment."""

    model_config = ConfigDict(extra="forbid")


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


class SkillOut(Out):
    id: UUID
    name: str
    slug: str


class UserMini(Out):
    id: UUID
    display_name: str
    avatar_url: str | None


__all__ = ["In", "Money", "Out", "Page", "PlainText", "SkillOut", "UserMini", "datetime"]
