from uuid import UUID

from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import cache, oidc, sessions
from app.core.errors import AppError, Conflict, NotFound
from app.models import ClientProfile, FreelancerProfile, Role, User, UserStatus
from app.repositories import projects as projects_repo
from app.repositories import users as repo
from app.schemas.common import Page, SkillOut
from app.schemas.users import (
    ClientProfileIn,
    ClientProfileOut,
    FreelancerProfileIn,
    FreelancerProfileOut,
    OnboardingIn,
)
from app.services import audit


async def add_profile(db: AsyncSession, user: User) -> None:
    """The empty profile matching a newly assigned role."""
    if user.role is Role.freelancer:
        await db.merge(FreelancerProfile(user_id=user.id))
    elif user.role is Role.client:
        await db.merge(ClientProfile(user_id=user.id))


async def onboard(
    db: AsyncSession, redis: Redis, user_id: UUID, session: sessions.Session | None, data: OnboardingIn, ip: str
) -> User:
    # The row lock makes "once only" hold for two parallel requests with different roles.
    user = await repo.lock(db, user_id)
    assert user is not None
    if user.role is not None:
        raise Conflict("Your account is already set up.", "already_onboarded")
    role = Role(data.role)
    # Keycloak first: if it fails nothing is stored and the user can simply try again.
    await oidc.admin.set_role(user.id, role)
    user.role, user.display_name = role, data.display_name
    await add_profile(db, user)
    await audit.record(db, "user.role_assigned", actor_id=user.id, resource_type="user", resource_id=user.id, ip=ip,
                       role=role.value, source="onboarding")
    await db.commit()
    await cache.invalidate(redis, "freelancer", "stats")
    if session:
        try:
            await sessions.fresh(redis, session, force=True)  # the old token does not carry the role
        except oidc.KeycloakUnavailable:
            pass  # the next request tries again
    return user


async def update_me(db: AsyncSession, redis: Redis, user: User, display_name: str | None) -> User:
    if display_name is not None and display_name != user.display_name:
        user.display_name = display_name
        await db.commit()
        await cache.invalidate(redis, "freelancer", "projects", "project")
    return user


# Profiles


def _freelancer_out(profile: FreelancerProfile, completed: int) -> FreelancerProfileOut:
    return FreelancerProfileOut(
        user=profile.user, headline=profile.headline, bio=profile.bio, hourly_rate=profile.hourly_rate, location=profile.location,
        portfolio_url=profile.portfolio_url, skills=profile.skills, completed_contracts=completed,
        member_since=profile.user.created_at,
    )


async def get_freelancer_profile(db: AsyncSession, user_id: UUID) -> FreelancerProfileOut:
    profile = await repo.freelancer_profile(db, user_id)
    if profile is None:
        raise NotFound("Freelancer not found.")
    return _freelancer_out(profile, (await repo.completed_contracts(db, [user_id])).get(user_id, 0))


async def update_freelancer_profile(db: AsyncSession, redis: Redis, user: User, data: FreelancerProfileIn) -> FreelancerProfileOut:
    ids = set(data.skill_ids)
    skills = await projects_repo.skills_by_ids(db, ids)
    if len(skills) != len(ids):
        raise AppError("One of the selected skills does not exist.", "unknown_skill")
    profile = await repo.freelancer_profile(db, user.id)
    if profile is None:
        raise NotFound("Freelancer not found.")
    for name, value in data.model_dump(exclude={"skill_ids"}).items():
        setattr(profile, name, value)
    profile.skills = skills
    await db.commit()
    await cache.invalidate(redis, "freelancer")
    return await get_freelancer_profile(db, user.id)


async def get_client_profile(db: AsyncSession, user_id: UUID) -> ClientProfileOut:
    profile = await repo.client_profile(db, user_id)
    if profile is None:
        raise NotFound("Profile not found.")
    return ClientProfileOut(
        user=profile.user, company_name=profile.company_name, bio=profile.bio, location=profile.location, website=profile.website,
        member_since=profile.user.created_at,
    )


async def update_client_profile(db: AsyncSession, user: User, data: ClientProfileIn) -> ClientProfileOut:
    profile = await repo.client_profile(db, user.id)
    if profile is None:
        raise NotFound("Profile not found.")
    for name, value in data.model_dump().items():
        setattr(profile, name, value)
    await db.commit()
    return await get_client_profile(db, user.id)


# Public pages


async def search_freelancers(
    db: AsyncSession, q: str | None, skill: str | None, page: int, page_size: int
) -> Page[FreelancerProfileOut]:
    rows, total = await repo.search_freelancers(db, q, skill, page, page_size)
    completed = await repo.completed_contracts(db, [p.user_id for p in rows])
    return Page(items=[_freelancer_out(p, completed.get(p.user_id, 0)) for p in rows], total=total, page=page, page_size=page_size)


async def public_freelancer(db: AsyncSession, redis: Redis, user_id: UUID) -> dict:
    async def load() -> dict:
        user = await db.get(User, user_id)
        if user is None or user.role is not Role.freelancer or user.status is not UserStatus.active:
            raise NotFound("Freelancer not found.")
        return (await get_freelancer_profile(db, user_id)).model_dump(mode="json")

    return await cache.cached(redis, "freelancer", str(user_id), load)


async def skills(db: AsyncSession, redis: Redis) -> list[dict]:
    async def load() -> list[dict]:
        return [SkillOut.model_validate(s).model_dump(mode="json") for s in await repo.skills(db)]

    return await cache.cached(redis, "skills", "all", load)
