from datetime import datetime
from uuid import UUID

from app.models import ContractStatus, MilestoneStatus
from app.schemas.common import Money, Out, UserMini
from app.schemas.projects import ProjectRef


class MilestoneOut(Out):
    id: UUID
    title: str
    amount: Money
    due_date: datetime
    position: int
    status: MilestoneStatus
    submitted_at: datetime | None
    approved_at: datetime | None


class ContractOut(Out):
    id: UUID
    project: ProjectRef
    client: UserMini
    freelancer: UserMini
    agreed_price: Money
    delivery_days: int
    deadline: datetime
    status: ContractStatus
    milestones: list[MilestoneOut]
    created_at: datetime
    completed_at: datetime | None
