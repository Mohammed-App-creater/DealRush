import { CheckCircle2, Clock, FileSignature, Lock } from "lucide-react";
import { cn } from "@/lib/utils";

interface DemoOffer {
  who: string;
  role: "client" | "freelancer";
  initials: string;
  amount: string;
  days: string;
  note: string;
  final?: boolean;
}

// An illustration of the product's offer exchange. The names are placeholders, not customers.
const OFFERS: DemoOffer[] = [
  { who: "Liam", role: "freelancer", initials: "LJ", amount: "$3,100", days: "21 days", note: "Covers the checkout rebuild and a full device pass." },
  { who: "Maya", role: "client", initials: "MB", amount: "$2,600", days: "21 days", note: "Our ceiling is lower. Can the device pass shrink?" },
  { who: "Liam", role: "freelancer", initials: "LJ", amount: "$2,850", days: "18 days", note: "I can drop tablet layouts and deliver three days sooner." },
  { who: "Maya", role: "client", initials: "MB", amount: "$2,800", days: "18 days", note: "Deal at this number. Sending it as final.", final: true },
];

/** The hero visual: what a negotiation looks like, from first number to contract. */
export function NegotiationDemo({ className }: { className?: string }) {
  return (
    <figure className={cn("relative", className)}>
      <div aria-hidden className="absolute -inset-4 -z-10 rounded-[2rem] bg-brand opacity-15 blur-2xl" />
      <div className="panel overflow-hidden shadow-lift" role="img" aria-label="Example negotiation: a freelancer opens at $3,100 for 21 days, the client counters at $2,600, the freelancer answers $2,850 for 18 days, and the client's final offer of $2,800 for 18 days is accepted by both, which creates the contract.">
        <div aria-hidden>
          <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">Negotiation room</p>
              <p className="truncate text-sm font-bold text-foreground">Checkout redesign for a ceramics shop</p>
            </div>
            <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-warning-soft px-2.5 py-1 text-xs font-semibold text-warning">
              <Clock className="size-3.5" />
              41h left
            </span>
          </div>

          <ol className="flex flex-col gap-3 bg-muted/60 px-4 py-4 sm:px-5">
            {OFFERS.map((offer, index) => {
              const mine = offer.role === "client";
              return (
                <li key={index} className={cn("flex items-end gap-2", mine && "flex-row-reverse")}>
                  <span className={cn("grid size-7 shrink-0 place-items-center rounded-full text-[0.625rem] font-bold", mine ? "bg-primary text-white" : "bg-card text-primary ring-1 ring-border")}>
                    {offer.initials}
                  </span>
                  <div
                    className={cn(
                      "max-w-[82%] rounded-2xl px-3.5 py-2.5 text-left",
                      offer.final ? "bg-brand text-white shadow-brand" : "bg-card ring-1 ring-border",
                      mine ? "rounded-br-md" : "rounded-bl-md",
                    )}
                  >
                    <p className={cn("flex flex-wrap items-center gap-x-2 text-[0.6875rem] font-semibold uppercase tracking-wide", offer.final ? "text-white/90" : "text-muted-foreground")}>
                      {offer.final ? (
                        <span className="flex items-center gap-1"><Lock className="size-3" /> Final offer</span>
                      ) : index === 0 ? "Proposal" : "Counteroffer"}
                      <span className="font-medium normal-case tracking-normal">from {offer.who}</span>
                    </p>
                    <p className={cn("tabular mt-0.5 text-lg font-extrabold leading-tight", offer.final ? "text-white" : "text-foreground")}>
                      {offer.amount} <span className={cn("text-sm font-semibold", offer.final ? "text-white/90" : "text-muted-foreground")}>· {offer.days}</span>
                    </p>
                    <p className={cn("mt-1 text-xs leading-relaxed", offer.final ? "text-white/95" : "text-muted-foreground")}>{offer.note}</p>
                  </div>
                </li>
              );
            })}
          </ol>

          <div className="grid gap-3 border-t border-border px-5 py-4 sm:grid-cols-[1fr_auto] sm:items-center">
            <div className="flex flex-wrap gap-2 text-xs font-semibold">
              <span className="flex items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-1 text-success">
                <CheckCircle2 className="size-3.5" /> Maya accepted
              </span>
              <span className="flex items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-1 text-success">
                <CheckCircle2 className="size-3.5" /> Liam accepted
              </span>
            </div>
            <p className="flex items-center gap-2 text-sm font-bold text-foreground">
              <FileSignature className="size-4 text-primary" />
              Contract created · $2,800
            </p>
          </div>
        </div>
      </div>
      <figcaption className="mt-3 text-center text-xs text-muted-foreground">An example exchange. Every number in a room is an offer on record.</figcaption>
    </figure>
  );
}
