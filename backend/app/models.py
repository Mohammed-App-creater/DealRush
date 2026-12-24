import uuid
from datetime import datetime
from decimal import Decimal
from enum import StrEnum

from sqlalchemy import (
    CheckConstraint, Column, DateTime, Enum, ForeignKey, Index, Integer, MetaData, Numeric, String, Table, Text,
    UniqueConstraint, func, text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Role(StrEnum):
    client = "client"
    freelancer = "freelancer"
    admin = "admin"


class UserStatus(StrEnum):
    active = "active"
    suspended = "suspended"


class Category(StrEnum):
    web_development = "web_development"
    mobile_apps = "mobile_apps"
    ui_ux_design = "ui_ux_design"
    data_ai = "data_ai"
    devops_cloud = "devops_cloud"
    writing_marketing = "writing_marketing"


class ProjectStatus(StrEnum):
    draft = "draft"
    open = "open"
    in_progress = "in_progress"
    completed = "completed"
    cancelled = "cancelled"
    removed = "removed"  # by an administrator


class ProposalStatus(StrEnum):
    submitted = "submitted"
    negotiating = "negotiating"
    accepted = "accepted"
    rejected = "rejected"
    withdrawn = "withdrawn"


class NegotiationStatus(StrEnum):
    active = "active"
    agreed = "agreed"
    rejected = "rejected"
    expired = "expired"
    cancelled = "cancelled"


class OfferStatus(StrEnum):
    pending = "pending"
    superseded = "superseded"
    accepted = "accepted"
    rejected = "rejected"


class ContractStatus(StrEnum):
    active = "active"
    submitted = "submitted"
    completed = "completed"
    cancelled = "cancelled"


class MilestoneStatus(StrEnum):
    pending = "pending"
    submitted = "submitted"
    approved = "approved"


class ReportStatus(StrEnum):
    open = "open"
    resolved = "resolved"
    dismissed = "dismissed"


class NotificationType(StrEnum):
    new_proposal = "new_proposal"
    proposal_accepted = "proposal_accepted"
    proposal_rejected = "proposal_rejected"
    negotiation_started = "negotiation_started"
    negotiation_message = "negotiation_message"
    counteroffer = "counteroffer"
    final_offer = "final_offer"
    offer_rejected = "offer_rejected"
    contract_created = "contract_created"
    contract_update = "contract_update"
    deadline_approaching = "deadline_approaching"


class Severity(StrEnum):
    info = "info"
    warning = "warning"
    critical = "critical"


def enum(cls: type[StrEnum], name: str) -> Enum:
    """VARCHAR plus CHECK: easier to evolve in migrations than native PostgreSQL enums."""
    return Enum(cls, name=name, native_enum=False, create_constraint=True, length=32, values_callable=lambda e: [m.value for m in e])


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={
        "ix": "ix_%(table_name)s_%(column_0_N_name)s",
        "uq": "uq_%(table_name)s_%(column_0_N_name)s",
        "ck": "ck_%(table_name)s_%(constraint_name)s",
        "fk": "fk_%(table_name)s_%(column_0_name)s",
        "pk": "pk_%(table_name)s",
    })
    type_annotation_map = {datetime: DateTime(timezone=True), Decimal: Numeric(12, 2)}
    # Fetch updated_at with the UPDATE itself: a later lazy load is impossible in async code.
    __mapper_args__ = {"eager_defaults": True}


class Timestamps:
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


class UUIDPk:
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)


def fk(target: str, ondelete: str = "CASCADE", **kw):
    return mapped_column(ForeignKey(target, ondelete=ondelete), **kw)


class User(Timestamps, Base):
    """id is the Keycloak subject. Credentials live only in Keycloak."""

    __tablename__ = "users"
    __table_args__ = (Index("ix_users_role_status", "role", "status"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(320), unique=True)
    display_name: Mapped[str] = mapped_column(String(120))
    avatar_url: Mapped[str | None] = mapped_column(String(500))
    role: Mapped[Role | None] = mapped_column(enum(Role, "role"))
    status: Mapped[UserStatus] = mapped_column(enum(UserStatus, "status"), default=UserStatus.active)
    last_login_at: Mapped[datetime | None]


freelancer_skills = Table(
    "freelancer_skills", Base.metadata,
    Column("profile_id", ForeignKey("freelancer_profiles.user_id", ondelete="CASCADE"), primary_key=True),
    Column("skill_id", ForeignKey("skills.id", ondelete="CASCADE"), primary_key=True, index=True),
)
project_skills = Table(
    "project_skills", Base.metadata,
    Column("project_id", ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True),
    Column("skill_id", ForeignKey("skills.id", ondelete="CASCADE"), primary_key=True, index=True),
)


class Skill(UUIDPk, Base):
    __tablename__ = "skills"
    name: Mapped[str] = mapped_column(String(60), unique=True)
    slug: Mapped[str] = mapped_column(String(60), unique=True)


class FreelancerProfile(Timestamps, Base):
    __tablename__ = "freelancer_profiles"
    user_id: Mapped[uuid.UUID] = fk("users.id", primary_key=True)
    headline: Mapped[str] = mapped_column(String(160), default="")
    bio: Mapped[str] = mapped_column(Text, default="")
    hourly_rate: Mapped[Decimal | None]
    location: Mapped[str | None] = mapped_column(String(120))
    portfolio_url: Mapped[str | None] = mapped_column(String(500))
    user: Mapped[User] = relationship()
    skills: Mapped[list[Skill]] = relationship(secondary=freelancer_skills, order_by=Skill.name)


class ClientProfile(Timestamps, Base):
    __tablename__ = "client_profiles"
    user_id: Mapped[uuid.UUID] = fk("users.id", primary_key=True)
    company_name: Mapped[str] = mapped_column(String(160), default="")
    bio: Mapped[str] = mapped_column(Text, default="")
    location: Mapped[str | None] = mapped_column(String(120))
    website: Mapped[str | None] = mapped_column(String(500))
    user: Mapped[User] = relationship()


class Project(UUIDPk, Timestamps, Base):
    __tablename__ = "projects"
    __table_args__ = (
        CheckConstraint("budget_min > 0 AND budget_max >= budget_min", name="budget_range"),
        Index("ix_projects_status_created_at", "status", "created_at"),
        Index("ix_projects_status_category", "status", "category"),
        Index("ix_projects_status_budget_max", "status", "budget_max"),
    )
    client_id: Mapped[uuid.UUID] = fk("users.id", index=True)
    title: Mapped[str] = mapped_column(String(160))
    summary: Mapped[str] = mapped_column(String(300))
    description: Mapped[str] = mapped_column(Text)
    category: Mapped[Category] = mapped_column(enum(Category, "category"))
    budget_min: Mapped[Decimal]
    budget_max: Mapped[Decimal]
    deadline: Mapped[datetime]
    status: Mapped[ProjectStatus] = mapped_column(enum(ProjectStatus, "status"), default=ProjectStatus.open)
    client: Mapped[User] = relationship()
    skills: Mapped[list[Skill]] = relationship(secondary=project_skills, order_by=Skill.name)


class Proposal(UUIDPk, Timestamps, Base):
    __tablename__ = "proposals"
    __table_args__ = (
        UniqueConstraint("project_id", "freelancer_id"),
        CheckConstraint("price > 0", name="price_positive"),
        CheckConstraint("delivery_days BETWEEN 1 AND 365", name="delivery_days_range"),
        Index("ix_proposals_freelancer_id_created_at", "freelancer_id", "created_at"),
    )
    project_id: Mapped[uuid.UUID] = fk("projects.id")
    freelancer_id: Mapped[uuid.UUID] = fk("users.id")
    price: Mapped[Decimal]
    delivery_days: Mapped[int] = mapped_column(Integer)
    cover_letter: Mapped[str] = mapped_column(Text)
    status: Mapped[ProposalStatus] = mapped_column(enum(ProposalStatus, "status"), default=ProposalStatus.submitted)
    project: Mapped[Project] = relationship()
    freelancer: Mapped[User] = relationship()


class Negotiation(UUIDPk, Timestamps, Base):
    __tablename__ = "negotiations"
    __table_args__ = (Index("ix_negotiations_status_expires_at", "status", "expires_at"),)
    project_id: Mapped[uuid.UUID] = fk("projects.id", index=True)
    proposal_id: Mapped[uuid.UUID] = fk("proposals.id", unique=True)
    client_id: Mapped[uuid.UUID] = fk("users.id", index=True)
    freelancer_id: Mapped[uuid.UUID] = fk("users.id", index=True)
    status: Mapped[NegotiationStatus] = mapped_column(enum(NegotiationStatus, "status"), default=NegotiationStatus.active)
    expires_at: Mapped[datetime]
    project: Mapped[Project] = relationship()
    proposal: Mapped[Proposal] = relationship()
    client: Mapped[User] = relationship(foreign_keys=[client_id])
    freelancer: Mapped[User] = relationship(foreign_keys=[freelancer_id])


class NegotiationMessage(UUIDPk, Timestamps, Base):
    __tablename__ = "negotiation_messages"
    __table_args__ = (Index("ix_negotiation_messages_negotiation_id_created_at", "negotiation_id", "created_at"),)
    negotiation_id: Mapped[uuid.UUID] = fk("negotiations.id")
    sender_id: Mapped[uuid.UUID] = fk("users.id")
    body: Mapped[str] = mapped_column(Text)
    sender: Mapped[User] = relationship()


class Offer(UUIDPk, Timestamps, Base):
    __tablename__ = "offers"
    __table_args__ = (
        CheckConstraint("amount > 0", name="amount_positive"),
        CheckConstraint("delivery_days BETWEEN 1 AND 365", name="delivery_days_range"),
        Index("ix_offers_negotiation_id_created_at", "negotiation_id", "created_at"),
        Index("uq_offers_one_pending", "negotiation_id", unique=True, postgresql_where=text("status = 'pending'")),
    )
    negotiation_id: Mapped[uuid.UUID] = fk("negotiations.id")
    sender_id: Mapped[uuid.UUID] = fk("users.id")
    amount: Mapped[Decimal]
    delivery_days: Mapped[int] = mapped_column(Integer)
    note: Mapped[str] = mapped_column(String(1000), default="")
    is_final: Mapped[bool] = mapped_column(default=False)
    status: Mapped[OfferStatus] = mapped_column(enum(OfferStatus, "status"), default=OfferStatus.pending)
    client_accepted_at: Mapped[datetime | None]
    freelancer_accepted_at: Mapped[datetime | None]


class Contract(UUIDPk, Timestamps, Base):
    __tablename__ = "contracts"
    __table_args__ = (Index("ix_contracts_status_deadline", "status", "deadline"),)
    # RESTRICT: a signed agreement must not vanish because something around it was deleted.
    project_id: Mapped[uuid.UUID] = fk("projects.id", "RESTRICT", unique=True)
    negotiation_id: Mapped[uuid.UUID] = fk("negotiations.id", "RESTRICT", unique=True)
    offer_id: Mapped[uuid.UUID] = fk("offers.id", "RESTRICT", unique=True)
    client_id: Mapped[uuid.UUID] = fk("users.id", "RESTRICT", index=True)
    freelancer_id: Mapped[uuid.UUID] = fk("users.id", "RESTRICT", index=True)
    agreed_price: Mapped[Decimal]
    delivery_days: Mapped[int] = mapped_column(Integer)
    deadline: Mapped[datetime]
    status: Mapped[ContractStatus] = mapped_column(enum(ContractStatus, "status"), default=ContractStatus.active)
    completed_at: Mapped[datetime | None]
    deadline_notified_at: Mapped[datetime | None]
    project: Mapped[Project] = relationship()
    client: Mapped[User] = relationship(foreign_keys=[client_id])
    freelancer: Mapped[User] = relationship(foreign_keys=[freelancer_id])
    milestones: Mapped[list["Milestone"]] = relationship(order_by="Milestone.position", cascade="all, delete-orphan")


class Milestone(UUIDPk, Timestamps, Base):
    __tablename__ = "milestones"
    __table_args__ = (UniqueConstraint("contract_id", "position"),)
    contract_id: Mapped[uuid.UUID] = fk("contracts.id")
    title: Mapped[str] = mapped_column(String(160))
    amount: Mapped[Decimal]
    due_date: Mapped[datetime]
    position: Mapped[int] = mapped_column(Integer)
    status: Mapped[MilestoneStatus] = mapped_column(enum(MilestoneStatus, "status"), default=MilestoneStatus.pending)
    submitted_at: Mapped[datetime | None]
    approved_at: Mapped[datetime | None]


class Notification(UUIDPk, Timestamps, Base):
    __tablename__ = "notifications"
    __table_args__ = (
        Index("ix_notifications_user_id_created_at", "user_id", "created_at"),
        Index("ix_notifications_unread", "user_id", postgresql_where=text("read_at IS NULL")),
    )
    user_id: Mapped[uuid.UUID] = fk("users.id")
    type: Mapped[NotificationType] = mapped_column(enum(NotificationType, "type"))
    title: Mapped[str] = mapped_column(String(160))
    body: Mapped[str] = mapped_column(String(500), default="")
    link: Mapped[str] = mapped_column(String(300), default="")
    read_at: Mapped[datetime | None]


class Report(UUIDPk, Timestamps, Base):
    __tablename__ = "reports"
    __table_args__ = (UniqueConstraint("project_id", "reporter_id"), Index("ix_reports_status_created_at", "status", "created_at"))
    project_id: Mapped[uuid.UUID] = fk("projects.id")
    reporter_id: Mapped[uuid.UUID] = fk("users.id")
    reason: Mapped[str] = mapped_column(String(1000))
    status: Mapped[ReportStatus] = mapped_column(enum(ReportStatus, "status"), default=ReportStatus.open)
    project: Mapped[Project] = relationship()
    reporter: Mapped[User] = relationship()


class AuditLog(UUIDPk, Base):
    """Append only. Never put tokens, passwords or message bodies in detail."""

    __tablename__ = "audit_logs"
    __table_args__ = (Index("ix_audit_logs_severity_created_at", "severity", "created_at"),)
    actor_id: Mapped[uuid.UUID | None] = fk("users.id", "SET NULL", index=True)
    action: Mapped[str] = mapped_column(String(80), index=True)
    resource_type: Mapped[str | None] = mapped_column(String(40))
    resource_id: Mapped[str | None] = mapped_column(String(64))
    ip: Mapped[str | None] = mapped_column(String(45))
    severity: Mapped[Severity] = mapped_column(enum(Severity, "severity"), default=Severity.info)
    detail: Mapped[dict] = mapped_column(JSONB, default=dict)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), index=True)
    actor: Mapped[User | None] = relationship()
