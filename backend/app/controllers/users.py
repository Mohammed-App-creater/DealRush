from typing import Annotated
from uuid import UUID

from fastapi import Query, Request

from app.controllers.paging import PageNo, PageSize
from app.deps import DB, AuthedUser, ClientUser, FreelancerUser, PrincipalDep, RedisDep, client_ip
from app.schemas.users import ClientProfileIn, FreelancerProfileIn, MeUpdate, OnboardingIn
from app.services import users


async def me(user: AuthedUser):
    return user


async def onboarding(request: Request, db: DB, redis: RedisDep, user: AuthedUser, principal: PrincipalDep, body: OnboardingIn):
    return await users.onboard(db, redis, user.id, principal.session, body, client_ip(request))


async def update_me(db: DB, redis: RedisDep, user: AuthedUser, body: MeUpdate):
    return await users.update_me(db, redis, user, body.display_name)


async def get_freelancer_profile(db: DB, user: FreelancerUser):
    return await users.get_freelancer_profile(db, user.id)


async def put_freelancer_profile(db: DB, redis: RedisDep, user: FreelancerUser, body: FreelancerProfileIn):
    return await users.update_freelancer_profile(db, redis, user, body)


async def get_client_profile(db: DB, user: ClientUser):
    return await users.get_client_profile(db, user.id)


async def put_client_profile(db: DB, user: ClientUser, body: ClientProfileIn):
    return await users.update_client_profile(db, user, body)


async def freelancers(
    db: DB, q: Annotated[str | None, Query(max_length=100)] = None, skill: Annotated[str | None, Query(max_length=60)] = None,
    page: PageNo = 1, page_size: PageSize = 12,
):
    return await users.search_freelancers(db, (q or "").strip() or None, skill or None, page, page_size)


async def freelancer(user_id: UUID, db: DB, redis: RedisDep):
    return await users.public_freelancer(db, redis, user_id)


async def skills(db: DB, redis: RedisDep):
    return await users.skills(db, redis)
