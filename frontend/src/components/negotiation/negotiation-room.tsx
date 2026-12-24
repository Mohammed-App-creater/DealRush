"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, CircleSlash, Eye, FileCheck2, Handshake, LogOut, TimerOff } from "lucide-react";
import { toast } from "sonner";
import { ErrorState } from "@/components/app/error-state";
import { StatusBadge } from "@/components/app/status-badge";
import { UserAvatar } from "@/components/app/user-avatar";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useNegotiationCountdown } from "@/hooks/use-negotiation-countdown";
import { useNegotiationRoom, type OfferInput } from "@/hooks/use-negotiation-room";
import { errorMessage, isApiError } from "@/lib/api";
import { useMe } from "@/lib/auth";
import { budgetRange, money } from "@/lib/format";
import type { NegotiationDetail } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ChatPanel } from "./chat-panel";
import { ConnectionIndicator } from "./connection-indicator";
import { CountdownChip } from "./countdown-chip";
import { CurrentOffer } from "./current-offer";
import { acceptedOffer, days, otherSide, partyOf, pendingOffer, viewerSide } from "./deal-logic";
import { OfferForm } from "./offer-form";
import { OfferHistory } from "./offer-history";
import { PriceTrack } from "./price-track";

function RoomSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading negotiation">
      <Skeleton className="h-5 w-32" />
      <Skeleton className="h-9 w-2/3 max-w-md" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_26rem]">
        <Skeleton className="h-[28rem] rounded-2xl" />
        <Skeleton className="h-[28rem] rounded-2xl" />
      </div>
    </div>
  );
}

function Outcome({ detail, expiredLocally, isClient }: { detail: NegotiationDetail; expiredLocally: boolean; isClient: boolean }) {
  const agreed = acceptedOffer(detail);
  if (detail.status === "agreed") {
    return (
      <div className="flex flex-col gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 sm:flex-row sm:items-center sm:justify-between" role="status">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-white">
            <Handshake className="size-5" aria-hidden="true" />
          </span>
          <div>
            <p className="font-semibold text-emerald-950">Deal agreed{agreed ? ` at ${money(agreed.amount)} in ${days(agreed.delivery_days)}` : ""}</p>
            <p className="text-sm text-emerald-900">Both sides accepted the final offer. The contract and its milestones are ready.</p>
          </div>
        </div>
        {detail.contract_id ? (
          <Link href={`/contracts/${detail.contract_id}`} className={cn(buttonVariants({ variant: "gradient" }), "h-11 shrink-0")}>
            <FileCheck2 className="size-4" aria-hidden="true" />
            Open contract
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        ) : null}
      </div>
    );
  }
  const ended = detail.status !== "active";
  if (!ended && !expiredLocally) return null;
  const expired = detail.status === "expired" || (!ended && expiredLocally);
  const Icon = expired ? TimerOff : CircleSlash;
  const title = expired ? "Time ran out" : detail.status === "rejected" ? "Negotiation ended without a deal" : "Negotiation cancelled";
  const text = expired
    ? "This negotiation expired before both sides accepted a final offer. The proposal is back to submitted."
    : detail.status === "rejected"
      ? "One side left the negotiation, so the proposal was marked as rejected."
      : "This negotiation was closed because the project went another way.";
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-slate-300 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between" role="status">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-slate-700 text-white">
          <Icon className="size-5" aria-hidden="true" />
        </span>
        <div>
          <p className="font-semibold text-slate-950">{title}</p>
          <p className="text-sm text-slate-700">
            {text} {expired && isClient ? "You can invite the freelancer again from the proposals page." : ""}
          </p>
        </div>
      </div>
      {expired && isClient ? (
        <Link href={`/projects/${detail.project.id}/proposals`} className={cn(buttonVariants({ variant: "outline" }), "h-11 shrink-0")}>
          View proposals
        </Link>
      ) : null}
    </div>
  );
}

export function NegotiationRoom({ id }: { id: string }) {
  const me = useMe();
  const myId = me.data?.id;
  const room = useNegotiationRoom(id, myId);
  const { detail, query } = room;
  const [tab, setTab] = useState<"chat" | "deal">("chat");
  const [leaving, setLeaving] = useState(false);

  const active = detail?.status === "active";
  const refetch = query.refetch;
  const countdown = useNegotiationCountdown(detail?.expires_at, active, () => void refetch());
  const expiredLocally = Boolean(active && countdown.expired);

  // The server marks expiry on its own schedule: keep asking until it does.
  useEffect(() => {
    if (!expiredLocally) return;
    const timer = setInterval(() => void refetch(), 5000);
    return () => clearInterval(timer);
  }, [expiredLocally, refetch]);

  if (query.isPending || me.isPending) return <RoomSkeleton />;
  if (query.isError || !detail) {
    const notFound = isApiError(query.error) && (query.error.status === 404 || query.error.status === 403);
    return (
      <div className="space-y-4">
        <Link href="/negotiations" className="inline-flex items-center gap-1.5 rounded text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-indigo-500">
          <ArrowLeft className="size-4" aria-hidden="true" />
          Negotiations
        </Link>
        {notFound ? (
          <div className="panel p-8 text-center">
            <p className="text-base font-semibold">This negotiation is not available</p>
            <p className="mt-1 text-sm text-muted-foreground">It does not exist, or you are not one of its two parties.</p>
          </div>
        ) : (
          <ErrorState error={query.error} onRetry={() => void refetch()} />
        )}
      </div>
    );
  }

  const side = viewerSide(detail, myId);
  const open = active && !expiredLocally;
  const them = side ? partyOf(detail, otherSide(side)) : null;
  const themOnline = them ? room.onlineUserIds.includes(them.id) : false;
  const pending = pendingOffer(detail);
  const shownOffer = acceptedOffer(detail) ?? pending;
  const busy = room.acceptOffer.isPending || room.rejectOffer.isPending || room.leave.isPending;
  const needsMe = Boolean(open && side && pending && pending.sender_id !== myId);

  const closedReason = !side
    ? "You are viewing this negotiation as an administrator. Only its two parties can write."
    : detail.status === "agreed"
      ? "The deal is agreed. Carry on in the contract."
      : expiredLocally || detail.status === "expired"
        ? "Time ran out, so this conversation is closed."
        : "This negotiation has ended, so the conversation is closed.";

  const submitOffer = async (input: OfferInput) => {
    const result = await room.sendOffer.mutateAsync(input);
    toast.success(input.is_final ? "Final offer sent" : "Counteroffer sent");
    return result;
  };
  const accept = async (offerId: string) => {
    try {
      const result = await room.acceptOffer.mutateAsync(offerId);
      toast.success("Offer accepted. The contract has been created.");
      return result;
    } catch (error) {
      toast.error(errorMessage(error, "The offer could not be accepted."));
      throw error;
    }
  };
  const reject = async (offerId: string) => {
    try {
      const result = await room.rejectOffer.mutateAsync(offerId);
      toast.success("Offer rejected");
      return result;
    } catch (error) {
      toast.error(errorMessage(error, "The offer could not be rejected."));
      throw error;
    }
  };
  const leave = async () => {
    try {
      await room.leave.mutateAsync();
      toast.success("You left the negotiation");
    } catch (error) {
      toast.error(errorMessage(error, "Could not leave the negotiation."));
    } finally {
      setLeaving(false);
    }
  };

  const offerError = room.sendOffer.error;

  return (
    <div className="space-y-4">
      {/* Polite announcements for new messages, offers and status changes */}
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {room.announcement}
      </p>

      <header className="space-y-3">
        <Link href="/negotiations" className="inline-flex items-center gap-1.5 rounded text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-indigo-500">
          <ArrowLeft className="size-4" aria-hidden="true" />
          Negotiations
        </Link>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="min-w-0 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                <Link href={`/projects/${detail.project.id}`} className="rounded outline-none hover:underline focus-visible:ring-2 focus-visible:ring-indigo-500">
                  {detail.project.title}
                </Link>
              </h1>
              <StatusBadge status={expiredLocally ? "expired" : detail.status} />
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              {them ? (
                <span className="inline-flex items-center gap-2">
                  <UserAvatar user={them} size="sm" />
                  <span>
                    with <span className="font-medium text-foreground">{them.display_name}</span> ({otherSide(side!)})
                  </span>
                  {active && room.connection === "live" ? (
                    <span className="inline-flex items-center gap-1 text-xs">
                      <span className={cn("size-2 rounded-full", themOnline ? "bg-emerald-600" : "border border-slate-400 bg-transparent")} aria-hidden="true" />
                      {themOnline ? "In the room" : "Not in the room"}
                    </span>
                  ) : null}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <Eye className="size-4" aria-hidden="true" />
                  {detail.client.display_name} (client) and {detail.freelancer.display_name} (freelancer)
                </span>
              )}
            </div>
          </div>
          <div className="hidden shrink-0 items-center gap-2 lg:flex">
            <ConnectionIndicator state={room.connection} retryInSeconds={room.retryInSeconds} onRetry={room.reconnectNow} ended={!active} />
            <CountdownChip countdown={countdown} running={active} size="lg" />
          </div>
        </div>
      </header>

      <Outcome detail={detail} expiredLocally={expiredLocally} isClient={side === "client"} />

      {/* Mobile: countdown, current number and the two views stay pinned while either view scrolls */}
      <div className="sticky top-16 z-10 -mx-4 border-y border-border bg-background/95 px-4 py-2 backdrop-blur lg:hidden">
        <div className="flex items-center justify-between gap-2">
          {active ? (
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <CountdownChip countdown={countdown} running={active} />
              <ConnectionIndicator state={room.connection} retryInSeconds={room.retryInSeconds} onRetry={room.reconnectNow} ended={!active} />
            </div>
          ) : (
            <p className="min-w-0 text-xs text-muted-foreground">
              {shownOffer ? (shownOffer.status === "accepted" ? "Agreed terms" : "Last offer on the table") : "No offer on the table, freelancer asked"}
            </p>
          )}
          <p className="shrink-0 text-right text-xs text-muted-foreground">
            {active ? (
              shownOffer ? (
                shownOffer.is_final ? (
                  <>
                    Final<span className="hidden sm:inline"> offer</span>
                  </>
                ) : (
                  "Offer"
                )
              ) : (
                "Asking"
              )
            ) : null}
            <span className="ml-1.5 text-sm font-semibold tabular-nums text-foreground">
              {money(shownOffer ? shownOffer.amount : detail.proposed_price)}
              {!active && shownOffer ? <span className="font-normal text-muted-foreground"> · {days(shownOffer.delivery_days)}</span> : null}
            </span>
          </p>
        </div>
        <div role="tablist" aria-label="Negotiation views" className="mt-2 grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
          {(["chat", "deal"] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              id={`room-tab-${value}`}
              aria-selected={tab === value}
              aria-controls={`room-panel-${value}`}
              onClick={() => setTab(value)}
              className={cn(
                "relative min-h-10 rounded-lg px-3 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-indigo-500 motion-reduce:transition-none",
                tab === value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {value === "chat" ? "Chat" : "Deal and offers"}
              {value === "deal" && needsMe && tab !== "deal" ? (
                <span className="ml-1.5 inline-flex items-center rounded-full bg-indigo-600 px-1.5 py-0.5 text-[11px] font-semibold text-white">Your move</span>
              ) : null}
            </button>
          ))}
        </div>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_26rem] xl:grid-cols-[minmax(0,1fr)_28rem]">
        <div id="room-panel-chat" role="tabpanel" aria-labelledby="room-tab-chat" className={cn("lg:sticky lg:top-20 lg:block", tab === "chat" ? "block" : "hidden")}>
          <ChatPanel
            detail={detail}
            myId={myId}
            canWrite={Boolean(open && side)}
            closedReason={closedReason}
            pending={room.pending}
            onSend={room.sendMessage}
            onRetry={room.retryMessage}
            onDiscard={room.discardMessage}
            error={room.socketError}
            onDismissError={room.clearSocketError}
            onShowDeal={() => setTab("deal")}
            className="h-[calc(100dvh-12.5rem)] min-h-[20rem] lg:h-[calc(100dvh-15.5rem)] lg:min-h-[28rem]"
          />
        </div>

        <div id="room-panel-deal" role="tabpanel" aria-labelledby="room-tab-deal" className={cn("space-y-4 lg:block", tab === "deal" ? "block" : "hidden")}>
          <section aria-label="Deal" className="panel space-y-5 p-4 sm:p-5">
            <dl className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-muted/60 p-3">
                <dt className="text-xs text-muted-foreground">Project budget</dt>
                <dd className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">{budgetRange(detail.budget_min, detail.budget_max)}</dd>
              </div>
              <div className="rounded-xl bg-muted/60 p-3">
                <dt className="text-xs text-muted-foreground">Freelancer asked</dt>
                <dd className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
                  {money(detail.proposed_price)} <span className="font-normal text-muted-foreground">· {days(detail.proposed_delivery_days)}</span>
                </dd>
              </div>
            </dl>

            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <h2 className="text-sm font-semibold text-foreground">{detail.status === "agreed" ? "Agreed offer" : "Current offer"}</h2>
                {needsMe ? (
                  <span className="inline-flex items-center rounded-full bg-indigo-600 px-2 py-0.5 text-xs font-semibold text-white">Your move</span>
                ) : open && side && pending && them ? (
                  <span className="text-xs text-muted-foreground">Waiting for {them.display_name}</span>
                ) : null}
              </div>
              <CurrentOffer detail={detail} offer={shownOffer} side={side} myId={myId} open={open} busy={busy} onAccept={accept} onReject={reject} />
            </div>

            <PriceTrack
              offers={detail.offers}
              proposed_price={detail.proposed_price}
              proposed_delivery_days={detail.proposed_delivery_days}
              client={detail.client}
              freelancer={detail.freelancer}
              budget_min={detail.budget_min}
              budget_max={detail.budget_max}
            />
          </section>

          {open && side && myId ? (
            <section aria-labelledby="make-offer-title" className="panel p-4 sm:p-5">
              <h2 id="make-offer-title" className="text-sm font-semibold text-foreground">
                {pending && pending.sender_id !== myId ? "Answer with your own offer" : pending ? "Change your offer" : "Make an offer"}
              </h2>
              <p className="mb-4 mt-0.5 text-xs text-muted-foreground">Sending an offer records your own acceptance of it.</p>
              <OfferForm
                key={detail.offers.length}
                detail={detail}
                side={side}
                pending={pending}
                myId={myId}
                submitting={room.sendOffer.isPending}
                serverFields={isApiError(offerError) ? offerError.fields : undefined}
                serverError={offerError ? errorMessage(offerError, "The offer could not be sent.") : null}
                onSubmit={submitOffer}
              />
            </section>
          ) : null}

          <section className="panel p-4 sm:p-5">
            <OfferHistory detail={detail} myId={myId} />
          </section>

          {open && side ? (
            <div className="flex justify-end">
              <Button type="button" variant="ghost" className="h-10 text-rose-700 hover:bg-rose-50 hover:text-rose-800" onClick={() => setLeaving(true)} disabled={busy}>
                <LogOut className="size-4" aria-hidden="true" />
                Leave negotiation
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      <Dialog open={leaving} onOpenChange={setLeaving}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Leave this negotiation?</DialogTitle>
            <DialogDescription>
              Leaving ends the negotiation for both of you without a deal, and the proposal is marked as rejected. If you only disagree with the current number, reject the offer or send your own instead.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setLeaving(false)} disabled={room.leave.isPending}>
              Stay
            </Button>
            <Button type="button" variant="destructive" onClick={() => void leave()} disabled={room.leave.isPending}>
              {room.leave.isPending ? "Leaving" : "Leave negotiation"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
