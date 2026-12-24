from collections.abc import Collection
from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload, selectinload

from app.models import ClientProfile, Contract, ContractStatus, FreelancerProfile, Role, Skill, User, UserStatus


async def lock(db: AsyncSession, user_id: UUID) -> User | None:
    stmt = select(User).where(User.id == user_id).with_for_update(key_share=True)
    return await db.scalar(stmt.execution_options(populate_existing=True))


async def insert_if_new(db: AsyncSession, user_id: UUID, email: str, display_name: str) -> bool:
    """False when the row exists, also when a parallel first sign-in just created it."""
    stmt = insert(User).values(id=user_id, email=email, display_name=display_name, status=UserStatus.active)
    return await db.scalar(stmt.on_conflict_do_nothing(index_elements=[User.id]).returning(User.id)) is not None


async def freelancer_profile(db: AsyncSession, user_id: UUID) -> FreelancerProfile | None:
    return await db.scalar(
        select(FreelancerProfile).where(FreelancerProfile.user_id == user_id)
        .options(joinedload(FreelancerProfile.user), selectinload(FreelancerProfile.skills))
        .execution_options(populate_existing=True)
    )


async def client_profile(db: AsyncSession, user_id: UUID) -> ClientProfile | None:
    return await db.scalar(
        select(ClientProfile).where(ClientProfile.user_id == user_id).options(joinedload(ClientProfile.user))
        .execution_options(populate_existing=True)
    )


async def search_freelancers(
    db: AsyncSession, q: str | None, skill: str | None, page: int, page_size: int
) -> tuple[list[FreelancerProfile], int]:
    stmt = (
        select(FreelancerProfile).join(FreelancerProfile.user)
        .where(User.role == Role.freelancer, User.status == UserStatus.active)
    )
    if q:
        stmt = stmt.where(or_(
            User.display_name.icontains(q, autoescape=True),
            FreelancerProfile.headline.icontains(q, autoescape=True),
            FreelancerProfile.bio.icontains(q, autoescape=True),
            FreelancerProfile.skills.any(Skill.name.icontains(q, autoescape=True)),
        ))
    if skill:
        stmt = stmt.where(FreelancerProfile.skills.any(Skill.slug == skill))
    total = await db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = await db.scalars(
        stmt.options(joinedload(FreelancerProfile.user), selectinload(FreelancerProfile.skills))
        .order_by(User.created_at.desc(), User.id).limit(page_size).offset((page - 1) * page_size)
    )
    return list(rows), total or 0


async def completed_contracts(db: AsyncSession, freelancer_ids: Collection[UUID]) -> dict[UUID, int]:
    rows = await db.execute(
        select(Contract.freelancer_id, func.count())
        .where(Contract.freelancer_id.in_(freelancer_ids), Contract.status == ContractStatus.completed)
        .group_by(Contract.freelancer_id)
    )
    return dict(rows.all())


async def skills(db: AsyncSession) -> list[Skill]:
    return list(await db.scalars(select(Skill).order_by(Skill.name)))
