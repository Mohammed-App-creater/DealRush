from uuid import UUID

from fastapi import Request

from app.controllers.paging import PageNo, PageSize
from app.deps import DB, ClientUser, CurrentUser, FreelancerUser, RedisDep, client_ip
from app.models import ContractStatus
from app.services import contracts


async def mine(
    db: DB, user: CurrentUser, status: ContractStatus | None = None, page: PageNo = 1, page_size: PageSize = 12
):
    return await contracts.list_mine(db, user, status, page, page_size)


async def get(contract_id: UUID, db: DB, user: CurrentUser):
    return await contracts.get(db, user, contract_id)


async def submit_milestone(contract_id: UUID, milestone_id: UUID, request: Request, db: DB, user: FreelancerUser):
    return await contracts.submit_milestone(db, user, contract_id, milestone_id, client_ip(request))


async def approve_milestone(contract_id: UUID, milestone_id: UUID, request: Request, db: DB, user: ClientUser):
    return await contracts.approve_milestone(db, user, contract_id, milestone_id, client_ip(request))


async def request_milestone_changes(contract_id: UUID, milestone_id: UUID, request: Request, db: DB, user: ClientUser):
    return await contracts.request_milestone_changes(db, user, contract_id, milestone_id, client_ip(request))


async def submit(contract_id: UUID, request: Request, db: DB, user: FreelancerUser):
    return await contracts.submit(db, user, contract_id, client_ip(request))


async def complete(contract_id: UUID, request: Request, db: DB, redis: RedisDep, user: ClientUser):
    return await contracts.complete(db, redis, user, contract_id, client_ip(request))


async def request_changes(contract_id: UUID, request: Request, db: DB, user: ClientUser):
    return await contracts.request_changes(db, user, contract_id, client_ip(request))
