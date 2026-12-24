"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { AlertCircle, ArrowDown, Check, Clock, Gavel, Handshake, MessagesSquare, RotateCcw, SendHorizontal, Trash2 } from "lucide-react";
import { UserAvatar } from "@/components/app/user-avatar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { PendingMessage } from "@/hooks/use-negotiation-room";
import { money } from "@/lib/format";
import type { NegotiationDetail, NegotiationMessage, Offer } from "@/lib/types";
import { cn } from "@/lib/utils";
import { clockTime, dayLabel, days, sideOfUser } from "./deal-logic";

const MAX_BODY = 2000;

type Entry =
  | { kind: "message"; at: string; key: string; message: NegotiationMessage }
  | { kind: "offer"; at: string; key: string; offer: Offer }
  | { kind: "pending"; at: string; key: string; pending: PendingMessage };

function OfferEvent({ offer, detail, mine, onShowDeal }: { offer: Offer; detail: NegotiationDetail; mine: boolean; onShowDeal?: () => void }) {
  const sender = sideOfUser(detail, offer.sender_id) === "client" ? detail.client : detail.freelancer;
  const Icon = offer.status === "accepted" ? Handshake : Gavel;
  const statusText =
    offer.status === "accepted" ? "Accepted by both" : offer.status === "superseded" ? "Replaced by a newer offer" : offer.status === "rejected" ? "Rejected" : "On the table";
  return (
    <li className="my-3 flex justify-center">
      <div
        className={cn(
          "w-full max-w-md rounded-2xl border px-4 py-3 text-sm",
          offer.status === "pending" ? "border-indigo-200 bg-indigo-50/70" : offer.status === "accepted" ? "border-emerald-200 bg-emerald-50/70" : "border-border bg-muted/50",
        )}
      >
        <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <Icon className="size-3.5" aria-hidden="true" />
          <span>
            {mine ? "You" : sender.display_name} sent a {offer.is_final ? "final offer" : "counteroffer"} · {clockTime(offer.created_at)}
          </span>
        </p>
        <p className={cn("mt-1 text-base font-semibold tabular-nums text-foreground", (offer.status === "superseded" || offer.status === "rejected") && "text-muted-foreground line-through decoration-1")}>
          {money(offer.amount)} <span className="text-sm font-normal text-muted-foreground no-underline">· {days(offer.delivery_days)}</span>
        </p>
        {offer.note ? <p className="mt-1 whitespace-pre-wrap break-words text-sm text-foreground/80">{offer.note}</p> : null}
        <p className="mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{statusText}</span>
          {offer.status === "pending" && onShowDeal ? (
            <button
              type="button"
              onClick={onShowDeal}
              className="-my-2 rounded py-2 font-medium text-indigo-700 underline underline-offset-2 outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-indigo-500 lg:hidden"
            >
              Review in Deal
            </button>
          ) : null}
        </p>
      </div>
    </li>
  );
}

interface Props {
  detail: NegotiationDetail;
  myId: string | undefined;
  /** False for administrators and once the room is closed. */
  canWrite: boolean;
  closedReason: string | null;
  pending: PendingMessage[];
  onSend: (body: string) => void;
  onRetry: (tempId: string) => void;
  onDiscard: (tempId: string) => void;
  error: string | null;
  onDismissError: () => void;
  /** Mobile: jump to the deal tab. */
  onShowDeal?: () => void;
  className?: string;
}

export function ChatPanel({ detail, myId, canWrite, closedReason, pending, onSend, onRetry, onDiscard, error, onDismissError, onShowDeal, className }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const [unseen, setUnseen] = useState(0);
  const [draft, setDraft] = useState("");
  const inputId = useId();
  const hintId = useId();

  const entries = useMemo<Entry[]>(() => {
    const merged: Entry[] = [
      ...detail.messages.map((message) => ({ kind: "message" as const, at: message.created_at, key: message.id, message })),
      ...detail.offers.map((offer) => ({ kind: "offer" as const, at: offer.created_at, key: `offer-${offer.id}`, offer })),
    ];
    merged.sort((a, b) => a.at.localeCompare(b.at));
    // Unconfirmed messages always sit at the end, whatever the local clock says.
    return [...merged, ...pending.map((p) => ({ kind: "pending" as const, at: p.createdAt, key: p.tempId, pending: p }))];
  }, [detail.messages, detail.offers, pending]);

  const count = entries.length;
  const lastKey = entries[count - 1]?.key;
  const previousCount = useRef(count);

  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const added = count - previousCount.current;
    previousCount.current = count;
    if (stickRef.current) {
      element.scrollTop = element.scrollHeight;
    } else if (added > 0) {
      setUnseen((n) => n + added);
    }
  }, [count, lastKey]);

  useEffect(() => {
    const element = scrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, []);

  const onScroll = () => {
    const element = scrollRef.current;
    if (!element) return;
    const nearBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
    stickRef.current = nearBottom;
    if (nearBottom && unseen) setUnseen(0);
  };

  const jumpToLatest = () => {
    const element = scrollRef.current;
    if (!element) return;
    stickRef.current = true;
    setUnseen(0);
    element.scrollTop = element.scrollHeight;
  };

  const trimmed = draft.trim();
  const tooLong = draft.length > MAX_BODY;
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!trimmed || tooLong || !canWrite) return;
    stickRef.current = true;
    onSend(trimmed);
    setDraft("");
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  let previousDay = "";
  return (
    <section aria-label="Conversation" className={cn("flex min-h-0 flex-col overflow-hidden panel", className)}>
      <div className="relative min-h-0 flex-1">
        <div ref={scrollRef} onScroll={onScroll} tabIndex={0} aria-label="Messages and offers, oldest first" role="group" className="h-full overflow-y-auto overscroll-contain px-3 py-4 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500 sm:px-5">
          {entries.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
              <span className="flex size-11 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
                <MessagesSquare className="size-5" aria-hidden="true" />
              </span>
              <p className="text-sm font-medium text-foreground">No messages yet</p>
              <p className="max-w-xs text-sm text-muted-foreground">
                {canWrite ? "Say hello, ask about scope, or put a number on the table from the deal panel." : "Nothing was said in this room."}
              </p>
            </div>
          ) : (
            <ol className="flex flex-col gap-1">
              {entries.map((entry, index) => {
                const day = dayLabel(entry.at);
                const showDay = day !== previousDay;
                previousDay = day;
                const divider = showDay ? (
                  <li key={`day-${entry.key}`} className="my-3 flex items-center gap-3 text-xs font-medium text-muted-foreground" aria-label={day}>
                    <span className="h-px flex-1 bg-border" />
                    {day}
                    <span className="h-px flex-1 bg-border" />
                  </li>
                ) : null;

                if (entry.kind === "offer") {
                  return [divider, <OfferEvent key={entry.key} offer={entry.offer} detail={detail} mine={entry.offer.sender_id === myId} onShowDeal={onShowDeal} />];
                }

                const mine = entry.kind === "pending" || entry.message.sender.id === myId;
                const sender = entry.kind === "message" ? entry.message.sender : null;
                const body = entry.kind === "message" ? entry.message.body : entry.pending.body;
                const previous = entries[index - 1];
                const continues = !showDay && previous?.kind === "message" && entry.kind === "message" && previous.message.sender.id === entry.message.sender.id;
                const failed = entry.kind === "pending" && entry.pending.state === "failed";
                return [
                  divider,
                  <li key={entry.key} className={cn("flex items-end gap-2", mine ? "justify-end" : "justify-start", continues ? "mt-0.5" : "mt-2.5")}>
                    {!mine && sender ? (
                      <span className={cn("shrink-0", continues && "invisible")} aria-hidden={continues || undefined}>
                        <UserAvatar user={sender} size="sm" />
                      </span>
                    ) : null}
                    <div className={cn("flex max-w-[82%] flex-col sm:max-w-[70%]", mine ? "items-end" : "items-start")}>
                      {!mine && sender && !continues ? <span className="mb-0.5 px-1 text-xs font-medium text-muted-foreground">{sender.display_name}</span> : null}
                      {mine ? <span className="sr-only">You:</span> : null}
                      <p
                        className={cn(
                          "whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed",
                          mine ? "rounded-br-md bg-indigo-600 text-white" : "rounded-bl-md bg-slate-100 text-slate-900",
                          entry.kind === "pending" && !failed && "opacity-75",
                          failed && "bg-rose-50 text-rose-950 ring-1 ring-inset ring-rose-300",
                        )}
                      >
                        {body}
                      </p>
                      <span className="mt-0.5 flex items-center gap-1 px-1 text-[11px] text-muted-foreground">
                        {entry.kind === "message" ? (
                          <>
                            <time dateTime={entry.message.created_at}>{clockTime(entry.message.created_at)}</time>
                            {mine ? (
                              <>
                                <Check className="size-3" aria-hidden="true" />
                                <span className="sr-only">sent</span>
                              </>
                            ) : null}
                          </>
                        ) : failed ? (
                          <>
                            <AlertCircle className="size-3 text-rose-700" aria-hidden="true" />
                            <span className="text-rose-800">Not sent</span>
                            <button type="button" onClick={() => onRetry(entry.pending.tempId)} className="ml-1 inline-flex items-center gap-1 rounded px-1 py-0.5 font-medium text-indigo-700 underline underline-offset-2 outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-indigo-500">
                              <RotateCcw className="size-3" aria-hidden="true" />
                              Try again
                            </button>
                            <button type="button" onClick={() => onDiscard(entry.pending.tempId)} className="inline-flex items-center gap-1 rounded px-1 py-0.5 font-medium text-slate-700 underline underline-offset-2 outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-indigo-500">
                              <Trash2 className="size-3" aria-hidden="true" />
                              Discard
                            </button>
                          </>
                        ) : (
                          <>
                            <Clock className="size-3" aria-hidden="true" />
                            Sending
                          </>
                        )}
                      </span>
                    </div>
                  </li>,
                ];
              })}
            </ol>
          )}
        </div>
        {unseen > 0 ? (
          <button type="button" onClick={jumpToLatest} className="absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-slate-900 px-3.5 py-2 text-xs font-medium text-white shadow-lg outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2">
            <ArrowDown className="size-3.5" aria-hidden="true" />
            {unseen} new
          </button>
        ) : null}
      </div>

      {error ? (
        <div role="alert" className="flex items-start gap-2 border-t border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-900">
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span className="flex-1">{error}</span>
          <button type="button" onClick={onDismissError} className="rounded px-1 font-medium underline underline-offset-2 outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-rose-600">
            Dismiss
          </button>
        </div>
      ) : null}

      {canWrite ? (
        <form onSubmit={submit} className="border-t border-border bg-card p-3">
          <label htmlFor={inputId} className="sr-only">
            Message
          </label>
          <div className="flex items-end gap-2">
            <Textarea
              id={inputId}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onKeyDown}
              rows={1}
              placeholder="Write a message"
              aria-describedby={hintId}
              aria-invalid={tooLong || undefined}
              className="max-h-32 min-h-11 flex-1 resize-none rounded-xl text-base sm:text-sm"
            />
            <Button type="submit" size="icon" disabled={!trimmed || tooLong} aria-label="Send message" className="size-11 shrink-0 rounded-xl">
              <SendHorizontal className="size-4" aria-hidden="true" />
            </Button>
          </div>
          <p id={hintId} className={cn("mt-1 px-1 text-xs", tooLong ? "text-rose-700" : "text-muted-foreground")}>
            {tooLong ? `${draft.length - MAX_BODY} characters over the ${MAX_BODY.toLocaleString("en-US")} limit` : draft.length > MAX_BODY - 200 ? `${MAX_BODY - draft.length} characters left` : "Enter to send, Shift + Enter for a new line"}
          </p>
        </form>
      ) : (
        <p className="border-t border-border bg-muted/40 px-4 py-3 text-center text-sm text-muted-foreground">{closedReason ?? "This conversation is read-only."}</p>
      )}
    </section>
  );
}
