"use client";

import { useId, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeftRight, Info, Lock, TriangleAlert } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { OfferInput } from "@/hooks/use-negotiation-room";
import { money } from "@/lib/format";
import type { NegotiationDetail, Offer } from "@/lib/types";
import { cn } from "@/lib/utils";
import { budgetPosition, days, otherSide, partyOf, type Side } from "./deal-logic";

const schema = z.object({
  amount: z
    .number("Enter an amount in dollars")
    .positive("The amount must be more than zero")
    .max(10_000_000, "That is more than this form accepts")
    .refine((value) => Math.round(value * 100) === value * 100, "Use at most two decimals"),
  delivery_days: z.number("Enter the number of days").int("Whole days only").min(1, "At least 1 day").max(730, "At most 730 days"),
  note: z.string().max(1000, "Keep the note under 1,000 characters"),
});
type FormValues = z.infer<typeof schema>;

interface Props {
  detail: NegotiationDetail;
  side: Side;
  pending: Offer | null;
  myId: string;
  submitting: boolean;
  /** Field errors from a 422, keyed by field name. */
  serverFields?: Record<string, string>;
  serverError?: string | null;
  onSubmit: (input: OfferInput) => Promise<unknown>;
}

export function OfferForm({ detail, side, pending, myId, submitting, serverFields, serverError, onSubmit }: Props) {
  const them = partyOf(detail, otherSide(side));
  const latest = detail.offers[detail.offers.length - 1];
  const [isFinal, setIsFinal] = useState(false);
  const [confirming, setConfirming] = useState<FormValues | null>(null);
  const ids = { amount: useId(), days: useId(), note: useId(), kind: useId() };

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    mode: "onTouched",
    defaultValues: {
      amount: latest?.amount ?? detail.proposed_price,
      delivery_days: latest?.delivery_days ?? detail.proposed_delivery_days,
      note: "",
    },
  });
  const amount = useWatch({ control, name: "amount" });
  const position = typeof amount === "number" && Number.isFinite(amount) && amount > 0 ? budgetPosition(amount, detail.budget_min, detail.budget_max) : null;

  const send = async (values: FormValues, final: boolean) => {
    try {
      await onSubmit({ ...values, note: values.note.trim(), is_final: final });
      reset({ ...values, note: "" });
      setIsFinal(false);
    } catch {
      // The parent shows the server's message; the values stay for another try.
    } finally {
      setConfirming(null);
    }
  };

  const onValid = (values: FormValues) => {
    if (isFinal) setConfirming(values);
    else void send(values, false);
  };

  const fieldError = (name: keyof FormValues) => errors[name]?.message ?? serverFields?.[name];
  const replaces = pending
    ? pending.sender_id === myId
      ? `This replaces your pending ${pending.is_final ? "final offer" : "counteroffer"} of ${money(pending.amount)}.`
      : `This replaces ${them.display_name}'s pending ${pending.is_final ? "final offer" : "counteroffer"} of ${money(pending.amount)}.`
    : null;

  return (
    <form onSubmit={handleSubmit(onValid)} noValidate className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor={ids.amount}>Amount (USD)</Label>
          <div className="relative">
            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground" aria-hidden="true">
              $
            </span>
            <Input
              id={ids.amount}
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              className="h-11 pl-7 text-base tabular-nums sm:text-sm"
              aria-invalid={fieldError("amount") ? true : undefined}
              aria-describedby={`${ids.amount}-hint`}
              {...register("amount", { valueAsNumber: true })}
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={ids.days}>Delivery (days)</Label>
          <Input
            id={ids.days}
            type="number"
            inputMode="numeric"
            step="1"
            min="1"
            className="h-11 text-base tabular-nums sm:text-sm"
            aria-invalid={fieldError("delivery_days") ? true : undefined}
            aria-describedby={fieldError("delivery_days") ? `${ids.days}-error` : undefined}
            {...register("delivery_days", { valueAsNumber: true })}
          />
        </div>
        <div className="col-span-2 -mt-1 space-y-1 text-xs" id={`${ids.amount}-hint`}>
          {fieldError("amount") ? (
            <p role="alert" className="text-rose-700">
              {fieldError("amount")}
            </p>
          ) : position && position !== "within" ? (
            <p className="flex items-start gap-1.5 text-amber-800">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              {position === "above" ? "Above" : "Below"} the project budget of {money(detail.budget_min)} to {money(detail.budget_max)}. You can still send it.
            </p>
          ) : (
            <p className="text-muted-foreground">
              Project budget {money(detail.budget_min)} to {money(detail.budget_max)}
            </p>
          )}
          {fieldError("delivery_days") ? (
            <p role="alert" id={`${ids.days}-error`} className="text-rose-700">
              {fieldError("delivery_days")}
            </p>
          ) : null}
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={ids.note}>
          Note <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Textarea
          id={ids.note}
          rows={2}
          placeholder="What changed, and why this number"
          className="min-h-16 resize-y text-base sm:text-sm"
          aria-invalid={fieldError("note") ? true : undefined}
          aria-describedby={fieldError("note") ? `${ids.note}-error` : undefined}
          {...register("note")}
        />
        {fieldError("note") ? (
          <p role="alert" id={`${ids.note}-error`} className="text-xs text-rose-700">
            {fieldError("note")}
          </p>
        ) : null}
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-foreground">What kind of offer is this?</legend>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          {[
            { final: false, title: "Counteroffer", text: "Keeps talking. They answer with their own number or reject it.", Icon: ArrowLeftRight },
            { final: true, title: "Final offer", text: "Binding. If they accept, the contract is created at these terms.", Icon: Lock },
          ].map(({ final, title, text, Icon }) => {
            const checked = isFinal === final;
            return (
              <label
                key={title}
                className={cn(
                  "relative flex cursor-pointer gap-2.5 rounded-xl border p-3 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-indigo-500 has-[:focus-visible]:ring-offset-2 motion-reduce:transition-none",
                  checked ? (final ? "border-violet-600 bg-violet-50 ring-1 ring-violet-600" : "border-indigo-500 bg-indigo-50") : "border-border bg-card hover:bg-muted/50",
                )}
              >
                <input type="radio" name={ids.kind} className="sr-only" checked={checked} onChange={() => setIsFinal(final)} />
                <span className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border", checked ? (final ? "border-violet-700" : "border-indigo-600") : "border-slate-400")} aria-hidden="true">
                  {checked ? <span className={cn("size-2 rounded-full", final ? "bg-violet-700" : "bg-indigo-600")} /> : null}
                </span>
                <span>
                  <span className="flex items-center gap-1.5 font-medium text-foreground">
                    <Icon className="size-3.5" aria-hidden="true" />
                    {title}
                  </span>
                  <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{text}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {isFinal ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-violet-300 bg-violet-50 px-3 py-2.5 text-violet-950">
          <Lock className="mt-0.5 size-4 shrink-0 text-violet-700" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-sm font-semibold">A final offer is a commitment</p>
            <p className="mt-0.5 text-xs leading-relaxed">
              If {them.display_name} accepts, the contract is created at these terms with no further step from you. You confirm once more before it is sent.
            </p>
          </div>
        </div>
      ) : null}

      {replaces ? (
        <p className="flex items-start gap-1.5 rounded-lg bg-muted/60 px-3 py-2 text-xs text-foreground/80">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          {replaces} Only one offer can be on the table.
        </p>
      ) : null}

      {serverError ? (
        <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-900">
          {serverError}
        </p>
      ) : null}

      <Button type="submit" disabled={submitting} className="h-11 w-full" variant="gradient">
        {isFinal && !submitting ? <Lock className="size-4" aria-hidden="true" /> : null}
        {submitting ? "Sending" : isFinal ? "Review final offer" : "Send counteroffer"}
      </Button>

      <Dialog open={confirming !== null} onOpenChange={(open) => (!open ? setConfirming(null) : undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Send this as your final offer?</DialogTitle>
            <DialogDescription>
              You are committing to these terms. If {them.display_name} accepts, a contract is created straight away, with no further step from you.
            </DialogDescription>
          </DialogHeader>
          {confirming ? (
            <dl className="grid grid-cols-2 gap-3 rounded-xl bg-muted/60 p-4 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Amount</dt>
                <dd className="text-lg font-semibold tabular-nums">{money(confirming.amount)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Delivery</dt>
                <dd className="text-lg font-semibold tabular-nums">{days(confirming.delivery_days)}</dd>
              </div>
              {confirming.note.trim() ? (
                <div className="col-span-2">
                  <dt className="text-xs text-muted-foreground">Note</dt>
                  <dd className="whitespace-pre-wrap break-words">{confirming.note.trim()}</dd>
                </div>
              ) : null}
            </dl>
          ) : null}
          {replaces ? <p className="text-sm text-muted-foreground">{replaces}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirming(null)} disabled={submitting}>
              Keep editing
            </Button>
            <Button type="button" variant="gradient" onClick={() => (confirming ? void send(confirming, true) : undefined)} disabled={submitting}>
              {submitting ? "Sending" : "Send final offer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}
