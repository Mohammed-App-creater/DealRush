from uuid import UUID

from fastapi import Request

from app.controllers.paging import PageNo, PageSize
from app.core.errors import Forbidden
from app.deps import DB, ClientUser, CurrentUser, FreelancerUser, RedisDep, client_ip
from app.models import ProposalStatus, Role
from app.schemas.proposals import ProposalCreate, ProposalSort, ProposalUpdate
from app.services import negotiations, proposals


async def submit(
    project_id: UUID, request: Request, db: DB, redis: RedisDep, user: FreelancerUser, body: ProposalCreate
):
    return await proposals.submit(db, redis, user, project_id, body, client_ip(request))


async def list_for_project(
    project_id: UUID, db: DB, user: CurrentUser, sort: ProposalSort = "newest", page: PageNo = 1, page_size: PageSize = 12
):
    if user.role not in (Role.client, Role.admin):
        raise Forbidden("Only the project owner can see its proposals")
    return await proposals.list_for_project(db, user, project_id, sort, page, page_size)


async def mine(
    db: DB, user: FreelancerUser, status: ProposalStatus | None = None, page: PageNo = 1, page_size: PageSize = 12
):
    return await proposals.list_mine(db, user, status, page, page_size)


async def get(proposal_id: UUID, db: DB, user: CurrentUser):
    return await proposals.get(db, user, proposal_id)


async def update(proposal_id: UUID, db: DB, user: FreelancerUser, body: ProposalUpdate):
    return await proposals.update(db, user, proposal_id, body)


async def withdraw(proposal_id: UUID, request: Request, db: DB, redis: RedisDep, user: FreelancerUser):
    return await proposals.withdraw(db, redis, user, proposal_id, client_ip(request))


async def reject(proposal_id: UUID, request: Request, db: DB, user: ClientUser):
    return await proposals.reject(db, user, proposal_id, client_ip(request))


async def invite(proposal_id: UUID, request: Request, db: DB, redis: RedisDep, user: ClientUser):
    return await negotiations.open_from_proposal(db, redis, user, proposal_id, client_ip(request), accept_terms=False)


async def accept(proposal_id: UUID, request: Request, db: DB, redis: RedisDep, user: ClientUser):
    return await negotiations.open_from_proposal(db, redis, user, proposal_id, client_ip(request), accept_terms=True)
