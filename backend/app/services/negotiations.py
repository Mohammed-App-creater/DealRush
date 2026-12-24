"""The negotiation workflow.

Lock order everywhere: project, then negotiation(s) by id, then proposals. A chat message takes only the negotiation
lock. State is always checked after the locks are held, and times are taken then too: the database's now() is the start
of the transaction, which would put a writer that had to wait before the one it waited for.
"""
from datetime import UTC, datetime, timedelta
from uuid import UUID

from redis.asyncio import Redis
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import ratelimit
from app.core.config import get_settings
from app.core.errors import Conflict, Forbidden, NotFound
from app.models import (
    Negotiation,
    NegotiationMessage,
    NegotiationStatus,
    NotificationType,
    Offer,
    OfferStatus,
    Project,
    ProjectStatus,
    Proposal,
    ProposalStatus,
    Role,
    User,
)
from app.repositories import negotiations as repo
from app.repositories import notifications as notifications_repo
from app.repositories import projects as projects_repo
from app.repositories import proposals as proposals_repo
from app.schemas.common import Page, UserMini
from app.schemas.negotiations import MessageOut, NegotiationDetail, NegotiationSummary, OfferCreate, OfferOut
from app.schemas.projects import ProjectRef
from app.services import audit, contracts, realtime
from app.services.notifications import notify
from app.services.projects import invalidate_project_caches

# A room is short lived; these caps only stop a pathological one from producing an unbounded response.
MAX_MESSAGES = 500
MAX_OFFERS = 200


def _link(negotiation_id: UUID) -> str:
    return f"/negotiations/{negotiation_id}"


def _terms(amount, delivery_days: int) -> str:
    return f"${amount:,.2f} in {delivery_days} days"


# --- reading ---

def _summary(n: Negotiation, latest: Offer | None, last: NegotiationMessage | None) -> dict:
    overdue = n.status == NegotiationStatus.active and n.expires_at <= datetime.now(UTC)
    return {
        "id": n.id,
        # Already closed for every write, so do not show it as open while the sweep has yet to run.
        "status": NegotiationStatus.expired if overdue else n.status,
        "expires_at": n.expires_at,
        "created_at": n.created_at,
        "project": ProjectRef.model_validate(n.project),
        "client": UserMini.model_validate(n.client),
        "freelancer": UserMini.model_validate(n.freelancer),
        "latest_offer": OfferOut.model_validate(latest) if latest else None,
        "last_message": MessageOut.model_validate(last) if last else None,
    }


async def list_mine(
    db: AsyncSession, user: User, status: NegotiationStatus | None, page: int, page_size: int
) -> Page[NegotiationSummary]:
    rows, total = await repo.list_for_user(db, user.id, status, datetime.now(UTC), page, page_size)
    ids = [n.id for n in rows]
    latest = await repo.latest_offers(db, ids) if ids else {}
    last = await repo.last_messages(db, ids) if ids else {}
    items = [NegotiationSummary(**_summary(n, latest.get(n.id), last.get(n.id))) for n in rows]
    return Page[NegotiationSummary](items=items, total=total, page=page, page_size=page_size)


async def _detail(db: AsyncSession, negotiation_id: UUID) -> NegotiationDetail:
    n = await repo.get(db, negotiation_id)
    assert n is not None
    offers = await repo.offers(db, n.id, MAX_OFFERS)
    messages = await repo.messages(db, n.id, MAX_MESSAGES)
    return NegotiationDetail(
        **_summary(n, offers[-1] if offers else None, messages[-1] if messages else None),
        proposal_id=n.proposal_id, budget_min=n.project.budget_min, budget_max=n.project.budget_max,
        proposed_price=n.proposal.price, proposed_delivery_days=n.proposal.delivery_days,
        offers=[OfferOut.model_validate(o) for o in offers],
        messages=[MessageOut.model_validate(m) for m in messages],
        contract_id=await repo.contract_id(db, n.id),
    )


async def get(db: AsyncSession, user: User, negotiation_id: UUID) -> NegotiationDetail:
    n = await db.get(Negotiation, negotiation_id)
    if n is None or (user.id not in (n.client_id, n.freelancer_id) and user.role != Role.admin):
        raise NotFound("Negotiation not found")
    return await _detail(db, negotiation_id)


async def require_party(db: AsyncSession, user: User, negotiation_id: UUID) -> Negotiation:
    if user.role == Role.admin:
        raise Forbidden("Administrators cannot take part in negotiations")
    n = await db.get(Negotiation, negotiation_id)
    if n is None or user.id not in (n.client_id, n.freelancer_id):
        raise NotFound("Negotiation not found")
    return n


# --- shared steps; callers hold the locks and commit ---

async def _lock_open(db: AsyncSession, user: User, negotiation_id: UUID) -> tuple[Project, Negotiation, datetime]:
    """Locks in order and returns only if the negotiation can still be acted on."""
    n = await require_party(db, user, negotiation_id)
    project = await projects_repo.lock(db, n.project_id)
    assert project is not None
    n = await repo.lock(db, negotiation_id)
    now = datetime.now(UTC)
    _require_active(n, now)
    if project.status != ProjectStatus.open:
        raise Conflict("The project is not open", "project_not_open")
    return project, n, now


def _require_active(n: Negotiation, now: datetime) -> None:
    if n.status != NegotiationStatus.active:
        raise Conflict(f"This negotiation is already closed ({n.status.value})", "negotiation_closed")
    if n.expires_at <= now:
        raise Conflict("This negotiation has expired", "negotiation_expired")


async def _retire_pending_offer(
    db: AsyncSession, n: Negotiation, events: realtime.Events, status: OfferStatus = OfferStatus.superseded
) -> None:
    offer = await repo.pending_offer(db, n.id)
    if offer:
        offer.status = status
        # Written now: the unit of work would insert a new pending offer first and hit the one-pending index.
        await db.flush()
        events.append((n.id, realtime.event("offer", OfferOut.model_validate(offer))))


async def _add_offer(db: AsyncSession, n: Negotiation, sender: User, data: OfferCreate, now: datetime,
                     events: realtime.Events) -> Offer:
    await _retire_pending_offer(db, n, events)
    is_client = sender.id == n.client_id
    offer = Offer(
        negotiation_id=n.id, sender_id=sender.id, **data.model_dump(), status=OfferStatus.pending, created_at=now,
        client_accepted_at=now if is_client else None, freelancer_accepted_at=None if is_client else now,
    )
    db.add(offer)
    n.updated_at = now
    await db.flush()
    events.append((n.id, realtime.event("offer", OfferOut.model_validate(offer))))
    return offer


async def end(
    db: AsyncSession, n: Negotiation, status: NegotiationStatus, events: realtime.Events, contract_id: UUID | None = None
) -> None:
    """Closes a locked negotiation. A leftover pending offer is retired so a re-invite cannot revive old terms."""
    await _retire_pending_offer(
        db, n, events, OfferStatus.rejected if status == NegotiationStatus.rejected else OfferStatus.superseded
    )
    n.status = status
    n.updated_at = datetime.now(UTC)
    contract = str(contract_id) if contract_id else None
    events.append((n.id, realtime.event("status", {"status": status.value, "contract_id": contract})))


# --- opening ---

async def open_from_proposal(
    db: AsyncSession, redis: Redis, client: User, proposal_id: UUID, ip: str | None, *, accept_terms: bool
) -> NegotiationDetail:
    """Invites the freelancer. With accept_terms the room opens on a final offer at the proposal's own terms, which the
    client has accepted by sending it and the freelancer still has to accept."""
    proposal = await proposals_repo.get(db, proposal_id)
    if proposal is None or proposal.project.client_id != client.id:
        raise NotFound("Proposal not found")
    project = await projects_repo.lock(db, proposal.project_id)
    assert project is not None
    n = await repo.lock_by_proposal(db, proposal_id)
    proposal = await proposals_repo.lock(db, proposal_id)
    now = datetime.now(UTC)
    events: realtime.Events = []
    if project.status != ProjectStatus.open:
        raise Conflict("The project is not open", "project_not_open")
    if n is not None and n.status == NegotiationStatus.active and n.expires_at <= now:
        await _expire(db, project, n, proposal, events)  # the sweep has not got to it yet
    if proposal.status != ProposalStatus.submitted:
        raise Conflict(f"This proposal is already {proposal.status.value}", "proposal_not_submitted")

    expires_at = now + timedelta(hours=get_settings().negotiation_hours)
    if n is None:
        n = Negotiation(
            project_id=project.id, proposal_id=proposal.id, client_id=client.id, freelancer_id=proposal.freelancer_id,
            status=NegotiationStatus.active, expires_at=expires_at, created_at=now,
        )
        db.add(n)
        await db.flush()
    else:
        n.status, n.expires_at, n.updated_at = NegotiationStatus.active, expires_at, now
    proposal.status = ProposalStatus.negotiating
    events.append((n.id, realtime.event("status", {"status": "active", "contract_id": None})))
    if accept_terms:
        terms = OfferCreate(
            amount=proposal.price, delivery_days=proposal.delivery_days, note="Accepted at your proposed terms.", is_final=True
        )
        await _add_offer(db, n, client, terms, now, events)
        notify(
            db, proposal.freelancer_id, NotificationType.proposal_accepted, "Your proposal was accepted",
            f"{client.display_name} accepted {_terms(proposal.price, proposal.delivery_days)} for {project.title}. "
            "Confirm to sign the contract.", _link(n.id),
        )
    else:
        notify(
            db, proposal.freelancer_id, NotificationType.negotiation_started, "Negotiation started",
            f"{client.display_name} invited you to negotiate {project.title}.", _link(n.id),
        )
    await audit.record(
        db, "proposal.accepted" if accept_terms else "negotiation.started", actor_id=client.id,
        resource_type="negotiation", resource_id=str(n.id), ip=ip, proposal_id=str(proposal_id),
    )
    await db.commit()
    await realtime.publish(redis, events)
    return await _detail(db, n.id)


# --- in the room ---

async def send_message(db: AsyncSession, redis: Redis, user: User, negotiation_id: UUID, body: str) -> MessageOut:
    await ratelimit.hit(redis, "message", str(user.id))
    await require_party(db, user, negotiation_id)
    n = await repo.lock(db, negotiation_id)
    now = datetime.now(UTC)
    _require_active(n, now)
    message = NegotiationMessage(negotiation_id=n.id, sender_id=user.id, body=body, created_at=now)
    db.add(message)
    n.updated_at = now
    other = n.freelancer_id if user.id == n.client_id else n.client_id
    # One unread notification per conversation, and none for somebody who is looking at the room.
    if str(other) not in await realtime.online_user_ids(redis, n.id) and not await notifications_repo.has_unread(
        db, other, NotificationType.negotiation_message, _link(n.id)
    ):
        notify(
            db, other, NotificationType.negotiation_message, f"New message from {user.display_name}", body[:200], _link(n.id)
        )
    await db.commit()
    out = MessageOut(
        id=message.id, negotiation_id=n.id, sender=UserMini.model_validate(user), body=body, created_at=now
    )
    await realtime.publish(redis, [(n.id, realtime.event("message", out))])
    return out


async def make_offer(
    db: AsyncSession, redis: Redis, user: User, negotiation_id: UUID, data: OfferCreate, ip: str | None
) -> OfferOut:
    await ratelimit.hit(redis, "offer", str(user.id))
    project, n, now = await _lock_open(db, user, negotiation_id)
    events: realtime.Events = []
    offer = await _add_offer(db, n, user, data, now, events)
    other = n.freelancer_id if user.id == n.client_id else n.client_id
    notify(
        db, other, NotificationType.final_offer if data.is_final else NotificationType.counteroffer,
        "Final offer" if data.is_final else "New counteroffer",
        f"{user.display_name} offers {_terms(data.amount, data.delivery_days)} for {project.title}.", _link(n.id),
    )
    await audit.record(
        db, "offer.submitted", actor_id=user.id, resource_type="negotiation", resource_id=str(n.id), ip=ip,
        offer_id=str(offer.id), amount=float(data.amount), is_final=data.is_final,
    )
    await db.commit()
    await realtime.publish(redis, events)
    return OfferOut.model_validate(offer)


async def _answerable_offer(db: AsyncSession, user: User, n: Negotiation, offer_id: UUID) -> Offer:
    offer = await repo.get_offer(db, n.id, offer_id)
    if offer is None:
        raise NotFound("Offer not found")
    if offer.sender_id == user.id:
        raise Forbidden("Only the other party can answer this offer", "own_offer")
    if offer.status != OfferStatus.pending:
        raise Conflict(f"This offer is already {offer.status.value}", "offer_not_pending")
    return offer


async def reject_offer(
    db: AsyncSession, redis: Redis, user: User, negotiation_id: UUID, offer_id: UUID, ip: str | None
) -> NegotiationDetail:
    project, n, now = await _lock_open(db, user, negotiation_id)
    offer = await _answerable_offer(db, user, n, offer_id)
    offer.status = OfferStatus.rejected
    n.updated_at = now
    notify(
        db, offer.sender_id, NotificationType.offer_rejected, "Offer declined",
        f"{user.display_name} declined {_terms(offer.amount, offer.delivery_days)} for {project.title}.", _link(n.id),
    )
    await audit.record(
        db, "offer.rejected", actor_id=user.id, resource_type="negotiation", resource_id=str(n.id), ip=ip,
        offer_id=str(offer.id),
    )
    await db.commit()
    await realtime.publish(redis, [(n.id, realtime.event("offer", OfferOut.model_validate(offer)))])
    return await _detail(db, n.id)


async def accept_offer(
    db: AsyncSession, redis: Redis, user: User, negotiation_id: UUID, offer_id: UUID, ip: str | None
) -> NegotiationDetail:
    """Second acceptance: turns the offer into a contract and settles everything else on the project, all or nothing."""
    project, n, now = await _lock_open(db, user, negotiation_id)
    offer = await _answerable_offer(db, user, n, offer_id)
    if not offer.is_final:
        raise Conflict("Only a final offer can be accepted. Send a final offer at these terms.", "offer_not_final")
    if user.id == n.client_id:
        offer.client_accepted_at = now
    else:
        offer.freelancer_accepted_at = now
    if not (offer.client_accepted_at and offer.freelancer_accepted_at):
        raise Conflict("Both parties have to accept", "acceptance_missing")

    offer.status = OfferStatus.accepted
    events: realtime.Events = [(n.id, realtime.event("offer", OfferOut.model_validate(offer)))]
    try:
        contract = await contracts.create_from_offer(db, project, n, offer, now)
    except IntegrityError as exc:
        # The locks already prevent this; the unique constraints are the backstop.
        await db.rollback()
        raise Conflict("A contract already exists for this project", "contract_exists") from exc
    await end(db, n, NegotiationStatus.agreed, events, contract.id)
    project.status = ProjectStatus.in_progress

    for other in await repo.lock_active(db, project.id):  # autoflush has already taken n out of this list
        await end(db, other, NegotiationStatus.cancelled, events)
    for proposal in await proposals_repo.lock_undecided(db, project.id):
        if proposal.id == n.proposal_id:
            proposal.status = ProposalStatus.accepted
            continue
        proposal.status = ProposalStatus.rejected
        notify(
            db, proposal.freelancer_id, NotificationType.proposal_rejected, "Project awarded",
            f"{project.title} was awarded to another freelancer.", f"/projects/{project.id}",
        )
    for party in (n.client_id, n.freelancer_id):
        notify(
            db, party, NotificationType.contract_created, "Contract created",
            f"{project.title}: {_terms(offer.amount, offer.delivery_days)}, agreed by both parties.",
            f"/contracts/{contract.id}",
        )
    await audit.record(
        db, "contract.created", actor_id=user.id, resource_type="contract", resource_id=str(contract.id), ip=ip,
        negotiation_id=str(n.id), offer_id=str(offer.id), amount=float(offer.amount),
    )
    await db.commit()
    await invalidate_project_caches(redis)
    await realtime.publish(redis, events)
    return await _detail(db, n.id)


async def leave(db: AsyncSession, redis: Redis, user: User, negotiation_id: UUID, ip: str | None) -> NegotiationDetail:
    project, n, _ = await _lock_open(db, user, negotiation_id)
    proposal = await proposals_repo.lock(db, n.proposal_id)
    events: realtime.Events = []
    await end(db, n, NegotiationStatus.rejected, events)
    proposal.status = ProposalStatus.rejected
    other = n.freelancer_id if user.id == n.client_id else n.client_id
    notify(
        db, other, NotificationType.proposal_rejected, "Negotiation ended",
        f"{user.display_name} left the negotiation for {project.title}.", _link(n.id),
    )
    await audit.record(
        db, "negotiation.left", actor_id=user.id, resource_type="negotiation", resource_id=str(n.id), ip=ip
    )
    await db.commit()
    await realtime.publish(redis, events)
    return await _detail(db, n.id)


# --- expiry ---

async def _expire(
    db: AsyncSession, project: Project, n: Negotiation, proposal: Proposal, events: realtime.Events
) -> None:
    await end(db, n, NegotiationStatus.expired, events)
    if proposal.status == ProposalStatus.negotiating:
        proposal.status = ProposalStatus.submitted
    for party in (n.client_id, n.freelancer_id):
        notify(
            db, party, NotificationType.offer_rejected, "Negotiation expired",
            f"Time ran out on {project.title} without an agreement.", _link(n.id),
        )
    await audit.record(db, "negotiation.expired", resource_type="negotiation", resource_id=str(n.id))


async def expire_if_overdue(db: AsyncSession, redis: Redis, negotiation_id: UUID) -> bool:
    n = await db.get(Negotiation, negotiation_id)
    if n is None:
        return False
    project = await projects_repo.lock(db, n.project_id)
    assert project is not None
    n = await repo.lock(db, negotiation_id)
    if n.status != NegotiationStatus.active or n.expires_at > datetime.now(UTC):
        await db.rollback()  # agreed, left or renewed while we waited
        return False
    events: realtime.Events = []
    await _expire(db, project, n, await proposals_repo.lock(db, n.proposal_id), events)
    await db.commit()
    await realtime.publish(redis, events)
    return True
