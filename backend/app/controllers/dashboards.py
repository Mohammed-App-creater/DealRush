from app.deps import DB, ClientUser, FreelancerUser
from app.services import dashboards


async def client(db: DB, user: ClientUser):
    return await dashboards.client_dashboard(db, user)


async def freelancer(db: DB, user: FreelancerUser):
    return await dashboards.freelancer_dashboard(db, user)
