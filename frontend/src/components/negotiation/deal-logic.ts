import type { NegotiationDetail, Offer, UserMini } from "@/lib/types";

export type Side = "client" | "freelancer";

/** Which party the signed-in user is. Null for anyone else (an administrator reads, never acts). */
export function viewerSide(detail: Pick<NegotiationDetail, "client" | "freelancer">, myId: string | undefined): Side | null {
  if (!myId) return null;
  if (detail.client.id === myId) return "client";
  if (detail.freelancer.id === myId) return "freelancer";
  return null;
}

export function sideOfUser(detail: Pick<NegotiationDetail, "client" | "freelancer">, userId: string): Side {
  return detail.client.id === userId ? "client" : "freelancer";
}

export function partyOf(detail: Pick<NegotiationDetail, "client" | "freelancer">, side: Side): UserMini {
  return side === "client" ? detail.client : detail.freelancer;
}

export function otherSide(side: Side): Side {
  return side === "client" ? "freelancer" : "client";
}

/** The one offer on the table, if any. */
export function pendingOffer(detail: Pick<NegotiationDetail, "offers">): Offer | null {
  for (let i = detail.offers.length - 1; i >= 0; i -= 1) {
    const offer = detail.offers[i]!;
    if (offer.status === "pending") return offer;
  }
  return null;
}

export function acceptedOffer(detail: Pick<NegotiationDetail, "offers">): Offer | null {
  return detail.offers.find((offer) => offer.status === "accepted") ?? null;
}

export interface OfferPermissions {
  /** Only a final offer, only from the other party, only while the room is open. */
  canAccept: boolean;
  canReject: boolean;
  /** Why accepting is not possible, for the interface to say out loud. */
  acceptBlockedReason: string | null;
}

export function offerPermissions(offer: Offer | null, myId: string | undefined, side: Side | null, open: boolean): OfferPermissions {
  if (!offer || !side || !myId || !open || offer.status !== "pending") {
    return { canAccept: false, canReject: false, acceptBlockedReason: null };
  }
  if (offer.sender_id === myId) {
    return {
      canAccept: false,
      canReject: false,
      acceptBlockedReason: offer.is_final
        ? "This is your final offer. It is with the other side now."
        : "This is your counteroffer. The other side answers with a number of their own, or rejects it.",
    };
  }
  if (!offer.is_final) {
    return {
      canAccept: false,
      canReject: true,
      acceptBlockedReason: "A counteroffer cannot be accepted. Answer with your own offer, and make it final when you are ready to commit.",
    };
  }
  return { canAccept: true, canReject: true, acceptBlockedReason: null };
}

export interface TrajectoryStep {
  /** 0 is the proposal, 1..n are the offers in order. */
  index: number;
  offer: Offer | null;
  /** Where each side stands after this step. Null until that side has named a number. */
  client: number | null;
  freelancer: number | null;
  /** Who moved at this step. */
  mover: Side;
}

/** How both sides' prices moved: the freelancer starts at the proposal price, the client joins with a first offer. */
export function trajectory(detail: Pick<NegotiationDetail, "offers" | "proposed_price" | "client" | "freelancer">): TrajectoryStep[] {
  const steps: TrajectoryStep[] = [
    { index: 0, offer: null, client: null, freelancer: detail.proposed_price, mover: "freelancer" },
  ];
  let client: number | null = null;
  let freelancer: number | null = detail.proposed_price;
  detail.offers.forEach((offer, i) => {
    const mover = sideOfUser(detail, offer.sender_id);
    if (mover === "client") client = offer.amount;
    else freelancer = offer.amount;
    if (offer.status === "accepted") {
      client = offer.amount;
      freelancer = offer.amount;
    }
    steps.push({ index: i + 1, offer, client, freelancer, mover });
  });
  return steps;
}

export interface Standing {
  client: number | null;
  freelancer: number | null;
  /** Absolute distance between the two, null while the client has not named a number. */
  gap: number | null;
  agreedAmount: number | null;
}

export function standing(detail: Pick<NegotiationDetail, "offers" | "proposed_price" | "client" | "freelancer">): Standing {
  const steps = trajectory(detail);
  const last = steps[steps.length - 1]!;
  const agreed = acceptedOffer(detail);
  return {
    client: last.client,
    freelancer: last.freelancer,
    gap: last.client !== null && last.freelancer !== null ? Math.abs(last.client - last.freelancer) : null,
    agreedAmount: agreed ? agreed.amount : null,
  };
}

/** "Above budget", "Within budget", "Below budget" relative to the project's range. */
export function budgetPosition(amount: number, budgetMin: number, budgetMax: number): "below" | "within" | "above" {
  if (amount < budgetMin) return "below";
  if (amount > budgetMax) return "above";
  return "within";
}

export function clockTime(iso: string): string {
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

export function dayLabel(iso: string): string {
  const day = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (day.toDateString() === today.toDateString()) return "Today";
  if (day.toDateString() === yesterday.toDateString()) return "Yesterday";
  return new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(day);
}

export function days(n: number): string {
  return `${n} ${n === 1 ? "day" : "days"}`;
}
