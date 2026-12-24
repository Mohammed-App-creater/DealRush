from uuid import UUID

from fastapi import Request, WebSocket

from app.controllers.paging import PageNo, PageSize
from app.core.errors import AppError
from app.deps import DB, CurrentUser, RedisDep, authenticate_websocket, client_ip, websocket_session_valid
from app.models import NegotiationStatus
from app.schemas.negotiations import MessageCreate, OfferCreate
from app.services import negotiations
from app.services.realtime import hub


async def mine(
    db: DB, user: CurrentUser, status: NegotiationStatus | None = None, page: PageNo = 1, page_size: PageSize = 12
):
    return await negotiations.list_mine(db, user, status, page, page_size)


async def get(negotiation_id: UUID, db: DB, user: CurrentUser):
    return await negotiations.get(db, user, negotiation_id)


async def send_message(negotiation_id: UUID, db: DB, redis: RedisDep, user: CurrentUser, body: MessageCreate):
    return await negotiations.send_message(db, redis, user, negotiation_id, body.body)


async def make_offer(
    negotiation_id: UUID, request: Request, db: DB, redis: RedisDep, user: CurrentUser, body: OfferCreate
):
    return await negotiations.make_offer(db, redis, user, negotiation_id, body, client_ip(request))


async def accept_offer(
    negotiation_id: UUID, offer_id: UUID, request: Request, db: DB, redis: RedisDep, user: CurrentUser
):
    return await negotiations.accept_offer(db, redis, user, negotiation_id, offer_id, client_ip(request))


async def reject_offer(
    negotiation_id: UUID, offer_id: UUID, request: Request, db: DB, redis: RedisDep, user: CurrentUser
):
    return await negotiations.reject_offer(db, redis, user, negotiation_id, offer_id, client_ip(request))


async def leave(negotiation_id: UUID, request: Request, db: DB, redis: RedisDep, user: CurrentUser):
    return await negotiations.leave(db, redis, user, negotiation_id, client_ip(request))


async def room(websocket: WebSocket, negotiation_id: UUID, db: DB, redis: RedisDep):
    try:
        user = await authenticate_websocket(websocket, db, redis)
        await negotiations.require_party(db, user, negotiation_id)
    except AppError as exc:
        # Accepted only to deliver a close code the browser can read: before accept it would just see a failed connection.
        await websocket.accept()
        await websocket.close(4000 + exc.status, exc.code)
        return
    # The socket may stay open for days: give the connection back now and borrow one per message.
    await db.close()

    async def on_message(body: str) -> None:
        try:
            await negotiations.send_message(db, redis, user, negotiation_id, body)
        finally:
            await db.close()

    await websocket.accept()
    await hub.serve(
        websocket, redis, negotiation_id, user.id, on_message, lambda: websocket_session_valid(websocket, redis)
    )
