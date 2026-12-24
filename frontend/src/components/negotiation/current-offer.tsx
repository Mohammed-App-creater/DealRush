"use client";

import { useState } from "react";
import { CheckCircle2, CircleDashed, FileSignature, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { dateTime, money } from "@/lib/format";
import type { NegotiationDetail, Offer } from "@/lib/types";
import { cn } from "@/lib/utils";
import { budgetPosition, days, offerPermissions, sideOfUser, type Side } from "./deal-logic";

function AcceptanceRow({ role, name, at, you }: { role: string; name: string; at: string | null; you: boolean }) {
  return (
    <li className="flex items-start gap-2 text-sm">
      {at ? (
        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-700" aria-hidden="true" />
      ) : (
        <CircleDashed className="mt-0.5 size-4 shrink-0 text-slate-500" aria-hidden="true" />
      )}
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
        <span className="min-w-0 break-words">
          <span className="font-medium text-foreground">{you ? "You" : name}</span>
          <span className="text-muted-foreground"> · {role}</span>
        </span>
        <span className={cn("text-xs", at ? "font-medium text-emerald-800" : "text-muted-foreground")}>
          {at ? <time dateTime={at}>Accepted {dateTime(at)}</time> : "Has not accepted"}
        </span>
      </span>
    </li>
  );
}

interface Props {
  detail: NegotiationDetail;
  /** The pending offer, or the accepted one once agreed. */
  offer: Offer | null;
  side: Side | null;
  myId: string | undefined;
  /** Room is active and the clock has not run out. */
  open: boolean;
  busy: boolean;
  onAccept: (offerId: string) => Promise<unknown>;
  onReject: (offerId: string) => Promise<unknown>;
}

export function CurrentOffer({ detail, offer, side, myId, open, busy, onAccept, onReject }: Props) {
  const [dialog, setDialog] = useState<"accept" | "reject" | null>(null);

  if (!offer) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-muted/30 p-4">
        <p className="text-sm font-medium text-foreground">No offer on the table</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {open && side
            ? `The proposal asks ${money(detail.proposed_price)} in ${days(detail.proposed_delivery_days)}. Send a counteroffer to open the bidding, or a final offer if you are ready to commit.`
            : "The last offer was rejected or replaced, and nothing new was sent."}
        </p>
      </div>
    );
  }

  const senderSide = sideOfUser(detail, offer.sender_id);
  const sender = senderSide === "client" ? detail.client : detail.freelancer;
  const mine = offer.sender_id === myId;
  const permissions = offerPermissions(offer, myId, side, open);
  const position = budgetPosition(offer.amount, detail.budget_min, detail.budget_max);
  const accepted = offer.status === "accepted";

  const run = async (action: (offerId: string) => Promise<unknown>) => {
    try {
      await action(offer.id);
    } catch {
      // The room shows the server's message and refetches.
    } finally {
      setDialog(null);
    }
  };

  return (
    <div className={cn("overflow-hidden rounded-2xl border", accepted ? "border-emerald-300" : offer.is_final ? "border-violet-300" : "border-indigo-200")}>
      <div className={cn("px-4 py-4 text-white", accepted ? "bg-emerald-700" : "bg-brand")}>
        <p className="flex items-center justify-between gap-2 text-xs font-medium text-white/90">
          <span>
            {accepted ? "Agreed terms" : `${offer.is_final ? "Final offer" : "Counteroffer"} from ${mine ? "you" : sender.display_name}`}
          </span>
          {offer.is_final && !accepted ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2 py-0.5">
              <Lock className="size-3" aria-hidden="true" />
              Final
            </span>
          ) : null}
        </p>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
          <span className="text-3xl font-semibold tabular-nums tracking-tight">{money(offer.amount)}</span>
          <span className="text-sm text-white/90">in {days(offer.delivery_days)}</span>
        </p>
        <p className="mt-1 text-xs text-white/90">
          {position === "within" ? "Within" : position === "above" ? `${money(offer.amount - detail.budget_max)} above` : `${money(detail.budget_min - offer.amount)} below`} the project budget
        </p>
      </div>

      <div className="space-y-3 bg-card p-4">
        {offer.note ? <p className="whitespace-pre-wrap break-words text-sm text-foreground/90">{offer.note}</p> : null}

        <div>
          <h4 className="mb-1.5 text-xs font-medium text-muted-foreground">Who has accepted</h4>
          <ul className="space-y-1.5">
            <AcceptanceRow role="client" name={detail.client.display_name} at={offer.client_accepted_at} you={side === "client"} />
            <AcceptanceRow role="freelancer" name={detail.freelancer.display_name} at={offer.freelancer_accepted_at} you={side === "freelancer"} />
          </ul>
        </div>

        {permissions.acceptBlockedReason ? <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs leading-relaxed text-foreground/80">{permissions.acceptBlockedReason}</p> : null}

        {permissions.canAccept || permissions.canReject ? (
          <div className="flex flex-col gap-2 sm:flex-row lg:flex-col xl:flex-row">
            {permissions.canAccept ? (
              <Button type="button" variant="gradient" className="min-h-11 flex-1" onClick={() => setDialog("accept")} disabled={busy}>
                <FileSignature className="size-4" aria-hidden="true" />
                Accept offer
              </Button>
            ) : null}
            {permissions.canReject ? (
              <Button type="button" variant="outline" className="min-h-11 flex-1" onClick={() => setDialog("reject")} disabled={busy}>
                Reject offer
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      <Dialog open={dialog === "accept"} onOpenChange={(next) => (!next ? setDialog(null) : undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Accept and create the contract?</DialogTitle>
            <DialogDescription>
              {sender.display_name} already committed by sending this final offer. Your acceptance is the second one, so the contract is created immediately and this negotiation closes. This cannot be undone here.
            </DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-2 gap-3 rounded-xl bg-muted/60 p-4 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">Agreed price</dt>
              <dd className="text-lg font-semibold tabular-nums">{money(offer.amount)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Delivery</dt>
              <dd className="text-lg font-semibold tabular-nums">{days(offer.delivery_days)}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs text-muted-foreground">Project</dt>
              <dd>{detail.project.title}</dd>
            </div>
          </dl>
          <p className="text-sm text-muted-foreground">Other proposals and negotiations for this project are closed when the contract is created.</p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialog(null)} disabled={busy}>
              Not yet
            </Button>
            <Button type="button" variant="gradient" onClick={() => void run(onAccept)} disabled={busy}>
              {busy ? "Creating contract" : "Accept and create contract"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "reject"} onOpenChange={(next) => (!next ? setDialog(null) : undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject this offer?</DialogTitle>
            <DialogDescription>
              {sender.display_name}&apos;s offer of {money(offer.amount)} in {days(offer.delivery_days)} is taken off the table. The negotiation stays open, so either of you can send a new offer.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialog(null)} disabled={busy}>
              Keep it
            </Button>
            <Button type="button" variant="destructive" onClick={() => void run(onReject)} disabled={busy}>
              {busy ? "Rejecting" : "Reject offer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
