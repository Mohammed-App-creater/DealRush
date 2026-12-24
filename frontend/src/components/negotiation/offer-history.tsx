import { Check, Lock, Minus } from "lucide-react";
import { dateTime, money, statusLabel } from "@/lib/format";
import type { NegotiationDetail, OfferStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { days, sideOfUser } from "./deal-logic";

const STATUS_STYLE: Record<OfferStatus, string> = {
  pending: "bg-indigo-50 text-indigo-800",
  accepted: "bg-emerald-50 text-emerald-800",
  rejected: "bg-rose-50 text-rose-800",
  superseded: "bg-slate-100 text-slate-700",
};

function Accepted({ at, label }: { at: string | null; label: string }) {
  return (
    <span className="inline-flex items-center gap-1" title={at ? `${label} accepted ${dateTime(at)}` : `${label} has not accepted`}>
      {at ? <Check className="size-3 text-emerald-700" aria-hidden="true" /> : <Minus className="size-3 text-slate-400" aria-hidden="true" />}
      <span className="sr-only">{at ? `${label} accepted.` : `${label} has not accepted.`}</span>
      <span aria-hidden="true">{label}</span>
    </span>
  );
}

/** Every offer, newest first. Also the table view of the price movement chart. */
export function OfferHistory({ detail, myId }: { detail: NegotiationDetail; myId: string | undefined }) {
  const offers = detail.offers.slice().reverse();
  return (
    <section aria-label="Offer history">
      <h3 className="text-sm font-semibold text-foreground">
        Offer history <span className="font-normal text-muted-foreground">({detail.offers.length})</span>
      </h3>
      <ol className="mt-3 space-y-0">
        {offers.map((offer, index) => {
          const side = sideOfUser(detail, offer.sender_id);
          const sender = side === "client" ? detail.client : detail.freelancer;
          const previousSame = detail.offers
            .slice(0, detail.offers.length - 1 - index)
            .reverse()
            .find((o) => o.sender_id === offer.sender_id);
          const base = previousSame?.amount ?? (side === "freelancer" ? detail.proposed_price : null);
          const delta = base === null ? null : offer.amount - base;
          return (
            <li key={offer.id} className="relative flex gap-3 pb-4 last:pb-0">
              <span className="absolute left-[5px] top-4 h-full w-px bg-border last:hidden" aria-hidden="true" />
              <span
                className={cn("relative mt-1.5 size-[11px] shrink-0 border-2 border-white ring-1", side === "client" ? "rounded-full bg-[#5b4be0] ring-[#5b4be0]" : "rotate-45 bg-[#0d9488] ring-[#0d9488]")}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  <span>
                    <span className="font-semibold tabular-nums text-foreground">{money(offer.amount)}</span>
                    <span className="text-muted-foreground"> · {days(offer.delivery_days)}</span>
                  </span>
                  {offer.is_final ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-800">
                      <Lock className="size-3" aria-hidden="true" />
                      Final
                    </span>
                  ) : null}
                  <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", STATUS_STYLE[offer.status])}>{offer.status === "pending" ? "On the table" : statusLabel(offer.status)}</span>
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {offer.sender_id === myId ? "You" : sender.display_name} ({side}) · <time dateTime={offer.created_at}>{dateTime(offer.created_at)}</time>
                  {delta !== null && delta !== 0 ? (
                    <span className="tabular-nums">
                      {" "}
                      · {delta > 0 ? "up" : "down"} {money(Math.abs(delta))} from {offer.sender_id === myId ? "your" : "their"} last price
                    </span>
                  ) : null}
                </p>
                {offer.note ? <p className="mt-1 whitespace-pre-wrap break-words text-sm text-foreground/80">{offer.note}</p> : null}
                <p className="mt-1 flex gap-3 text-xs text-muted-foreground">
                  <Accepted at={offer.client_accepted_at} label="Client" />
                  <Accepted at={offer.freelancer_accepted_at} label="Freelancer" />
                </p>
              </div>
            </li>
          );
        })}
        <li className="relative flex gap-3">
          <span className="relative mt-1.5 size-[11px] shrink-0 rotate-45 border-2 border-white bg-slate-400 ring-1 ring-slate-400" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-sm">
              <span className="font-semibold tabular-nums text-foreground">{money(detail.proposed_price)}</span>
              <span className="text-muted-foreground"> · {days(detail.proposed_delivery_days)}</span>
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">Original proposal from {detail.freelancer.id === myId ? "you" : detail.freelancer.display_name}</p>
          </div>
        </li>
      </ol>
    </section>
  );
}
