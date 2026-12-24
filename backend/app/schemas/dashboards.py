from datetime import datetime
from uuid import UUID

from app.schemas.common import Money, Out
from app.schemas.negotiations import MessageOut
from app.schemas.projects import ProjectSummary
from app.schemas.proposals import ProposalOut


class Activity(Out):
    id: UUID
    kind: str
    text: str
    link: str | None
    created_at: datetime


class ChartPoint(Out):
    label: str
    value: float


class ProjectPerformance(Out):
    project_id: UUID
    title: str
    proposals: int
    avg_price: Money
    budget_max: Money


class RecentMessage(Out):
    negotiation_id: UUID
    project_title: str
    message: MessageOut


class ClientDashboard(Out):
    total_projects: int
    active_projects: int
    total_proposals: int
    active_negotiations: int
    completed_contracts: int
    total_spent: Money
    proposals_by_day: list[ChartPoint]
    project_performance: list[ProjectPerformance]
    recent_projects: list[ProjectSummary]
    recent_activity: list[Activity]


class FreelancerDashboard(Out):
    available_projects: int
    submitted_proposals: int
    pending_negotiations: int
    active_contracts: int
    completed_projects: int
    total_earnings: Money
    earnings_by_month: list[ChartPoint]
    recent_proposals: list[ProposalOut]
    recent_messages: list[RecentMessage]
    recent_activity: list[Activity]
