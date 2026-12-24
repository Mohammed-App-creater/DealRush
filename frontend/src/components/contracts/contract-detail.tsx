"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Banknote, Check, CircleDashed, FileSearch, Flag, Hourglass, PartyPopper } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { PageHeader } from "@/components/app/page-header";
import { StatusBadge } from "@/components/app/status-badge";
import { UserAvatar } from "@/components/app/user-avatar";
import { ConfirmAction } from "@/components/dashboard/confirm-action";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage, isApiError } from "@/lib/api";
import { useMe } from "@/lib/auth";
import { date, dateTime, days, money } from "@/lib/format";
import type { Contract, Milestone } from "@/lib/types";
import { cn } from "@/lib/utils";
import { contractKeys, contractProgress, daysUntil, MilestoneBar } from "./contract-shared";

type Side = "client" | "freelancer" | null;

interface Pending {
  path: string;
  title: string;
  description: string;
  confirm: string;
  done: string;
  destructive?: boolean;
}

function nextStep(contract: Contract, side: Side): { text: string; mine: boolean } | null {
  if (contract.status === "completed") return null;
  if (contract.status === "cancelled") return null;
  const sorted = contract.milestones.slice().sort((a, b) => a.position - b.position);
  if (contract.status === "submitted") {
    return side === "client"
      ? { text: "All the work has been handed over. Review it, then complete the contract or ask for changes.", mine: true }
      : { text: "You handed over the finished work. The client now completes the contract or asks for changes.", mine: false };
  }
  const review = sorted.find((m) => m.status === "submitted");
  if (review) {
    return side === "client"
      ? { text: `"${review.title}" is waiting for your review.`, mine: true }
      : { text: `"${review.title}" is with the client for review.`, mine: false };
  }
  const todo = sorted.find((m) => m.status === "pending");
  if (todo) {
    return side === "freelancer"
      ? { text: `Next up: "${todo.title}", due ${date(todo.due_date)}. Submit it when the work is ready.`, mine: true }
      : { text: `The freelancer is working on "${todo.title}", due ${date(todo.due_date)}.`, mine: false };
  }
  return side === "freelancer"
    ? { text: "Every milestone is approved. Hand over the finished work for final sign-off.", mine: true }
    : { text: "Every milestone is approved. The freelancer hands over the finished work next.", mine: false };
}

function MilestoneItem({ milestone, last, side, contractActive, onAction, busy }: { milestone: Milestone; last: boolean; side: Side; contractActive: boolean; onAction: (pending: Pending) => void; busy: boolean }) {
  const approved = milestone.status === "approved";
  const submitted = milestone.status === "submitted";
  const Icon = approved ? Check : submitted ? FileSearch : CircleDashed;
  return (
    <li className="relative flex gap-4 pb-6 last:pb-0">
      {!last ? <span className={cn("absolute left-[17px] top-9 h-[calc(100%-2.25rem)] w-0.5", approved ? "bg-primary" : "bg-border")} aria-hidden="true" /> : null}
      <span className={cn("relative flex size-9 shrink-0 items-center justify-center rounded-full border-2", approved ? "border-primary bg-primary text-primary-foreground" : submitted ? "border-primary bg-secondary text-primary" : "border-input bg-card text-muted-foreground")}>
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
          <div className="min-w-0 flex-1 basis-60">
            <h3 className="font-semibold text-foreground">
              <span className="text-muted-foreground">{milestone.position}.</span> {milestone.title}
            </h3>
            <p className="text-sm text-muted-foreground">
              Due {date(milestone.due_date)}
              {milestone.submitted_at ? ` · submitted ${dateTime(milestone.submitted_at)}` : ""}
              {milestone.approved_at ? ` · approved ${dateTime(milestone.approved_at)}` : ""}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <span className="text-base font-bold tabular-nums text-foreground">{money(milestone.amount)}</span>
            <StatusBadge status={milestone.status} label={submitted ? "In review" : undefined} />
          </div>
        </div>
        {contractActive && side === "freelancer" && milestone.status === "pending" ? (
          <Button
            type="button"
            variant="gradient"
            className="mt-3 h-10 px-4"
            disabled={busy}
            onClick={() =>
              onAction({
                path: `milestones/${milestone.id}/submit`,
                title: `Submit "${milestone.title}" for review?`,
                description: "The client is notified and can approve it or ask for changes.",
                confirm: "Submit milestone",
                done: "Milestone submitted for review",
              })
            }
          >
            Submit for review
          </Button>
        ) : null}
        {contractActive && side === "client" && submitted ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="gradient"
              className="h-10 px-4"
              disabled={busy}
              onClick={() =>
                onAction({
                  path: `milestones/${milestone.id}/approve`,
                  title: `Approve "${milestone.title}"?`,
                  description: `You confirm this part of the work is done. ${money(milestone.amount)} is recorded as earned for this milestone. No money moves in DealRush.`,
                  confirm: "Approve milestone",
                  done: "Milestone approved",
                })
              }
            >
              Approve
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-10 px-4"
              disabled={busy}
              onClick={() =>
                onAction({
                  path: `milestones/${milestone.id}/request-changes`,
                  title: `Ask for changes to "${milestone.title}"?`,
                  description: "The milestone goes back to the freelancer, who can submit it again. Say what needs changing in your negotiation room or however you two keep in touch.",
                  confirm: "Request changes",
                  done: "Changes requested",
                })
              }
            >
              Request changes
            </Button>
          </div>
        ) : null}
      </div>
    </li>
  );
}

export function ContractDetail({ id }: { id: string }) {
  const me = useMe();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<Pending | null>(null);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-off read of the local clock after mount
    setNow(Date.now());
  }, []);

  const query = useQuery({ queryKey: contractKeys.detail(id), queryFn: () => api.get<Contract>(`/contracts/${id}`), refetchInterval: 30_000, refetchOnWindowFocus: true });

  const mutation = useMutation({
    mutationFn: (action: Pending) => api.post<Contract>(`/contracts/${id}/${action.path}`),
    onSuccess: (contract, action) => {
      if (contract && typeof contract === "object" && "milestones" in contract) queryClient.setQueryData(contractKeys.detail(id), contract);
      toast.success(action.done);
      setPending(null);
      void queryClient.invalidateQueries({ queryKey: contractKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (error) => {
      toast.error(errorMessage(error, "That did not work. The contract may have changed."));
      setPending(null);
      void queryClient.invalidateQueries({ queryKey: contractKeys.detail(id) });
    },
  });

  const back = (
    <Link href="/contracts" className="inline-flex items-center gap-1.5 rounded font-medium hover:text-foreground">
      <ArrowLeft className="size-4" aria-hidden="true" />
      Contracts
    </Link>
  );

  if (query.isPending) {
    return (
      <div className="space-y-5" aria-busy="true" aria-label="Loading contract">
        <Skeleton className="h-16 w-full max-w-lg" />
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <Skeleton className="h-96 rounded-2xl" />
          <Skeleton className="h-80 rounded-2xl" />
        </div>
      </div>
    );
  }
  if (query.isError) {
    const hidden = isApiError(query.error) && (query.error.status === 404 || query.error.status === 403);
    return (
      <div className="space-y-5">
        <PageHeader title="Contract" eyebrow={back} />
        <div className="panel">
          {hidden ? <EmptyState icon={FileSearch} title="This contract is not available" description="It does not exist, or you are not one of its two parties." /> : <ErrorState error={query.error} onRetry={() => void query.refetch()} />}
        </div>
      </div>
    );
  }

  const contract = query.data;
  const side: Side = contract.client.id === me.data?.id ? "client" : contract.freelancer.id === me.data?.id ? "freelancer" : null;
  const sorted = contract.milestones.slice().sort((a, b) => a.position - b.position);
  const progress = contractProgress(contract);
  const step = nextStep(contract, side);
  const allApproved = progress.total > 0 && progress.approved === progress.total;
  const left = now === null ? null : daysUntil(contract.deadline, now);
  const open = contract.status === "active" || contract.status === "submitted";

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={back}
        title={contract.project.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={contract.status} />
            <span>Contract created {date(contract.created_at)}</span>
          </span>
        }
        actions={
          <Link href={`/projects/${contract.project.id}`} className="rounded text-sm font-medium text-primary underline-offset-4 hover:underline">
            View project
          </Link>
        }
      />

      {contract.status === "completed" ? (
        <div className="flex items-start gap-3 rounded-2xl border border-success/30 bg-success-soft p-4" role="status">
          <PartyPopper className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
          <div>
            <p className="font-semibold text-foreground">Contract completed{contract.completed_at ? ` on ${date(contract.completed_at)}` : ""}</p>
            <p className="text-sm text-foreground/80">The client signed off the work and the project is closed.</p>
          </div>
        </div>
      ) : step ? (
        <div className={cn("flex items-start gap-3 rounded-2xl border p-4", step.mine ? "border-primary/30 bg-secondary" : "border-border bg-card")} role="status">
          {step.mine ? <Flag className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" /> : <Hourglass className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />}
          <div>
            <p className="text-sm font-semibold text-foreground">{side === null ? "Where this stands" : step.mine ? "Your move" : "Waiting on the other side"}</p>
            <p className="text-sm text-foreground/85">{step.text}</p>
          </div>
        </div>
      ) : null}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section className="panel p-4 sm:p-6" aria-labelledby="milestones-title">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="milestones-title" className="text-base font-semibold text-foreground">
                Milestones
              </h2>
              <p className="text-sm text-muted-foreground">
                {progress.approved} of {progress.total} approved · <span className="tabular-nums">{money(progress.approvedAmount)}</span> of <span className="tabular-nums">{money(contract.agreed_price)}</span> recorded as earned
              </p>
            </div>
            <span className="text-2xl font-bold tabular-nums text-primary">{progress.percent}%</span>
          </div>
          <MilestoneBar contract={contract} className="mt-3" />

          <ol className="mt-6">
            {sorted.map((milestone, index) => (
              <MilestoneItem key={milestone.id} milestone={milestone} last={index === sorted.length - 1} side={side} contractActive={contract.status === "active"} onAction={setPending} busy={mutation.isPending} />
            ))}
          </ol>

          {open && side ? (
            <div className="mt-6 border-t border-border pt-5">
              <h3 className="text-sm font-semibold text-foreground">Final sign-off</h3>
              {side === "freelancer" ? (
                contract.status === "active" ? (
                  <>
                    <p className="mt-1 text-sm text-muted-foreground">{allApproved ? "All milestones are approved. Hand over the finished work so the client can complete the contract." : "You can hand over the finished work once every milestone is approved."}</p>
                    <Button
                      type="button"
                      variant="gradient"
                      className="mt-3 h-11 px-5"
                      disabled={!allApproved || mutation.isPending}
                      onClick={() =>
                        setPending({
                          path: "submit",
                          title: "Hand over the finished work?",
                          description: "The client is asked to complete the contract. They can still ask for changes.",
                          confirm: "Submit for sign-off",
                          done: "Work submitted for final sign-off",
                        })
                      }
                    >
                      Submit work for sign-off
                    </Button>
                  </>
                ) : (
                  <p className="mt-1 text-sm text-muted-foreground">Submitted. Waiting for the client to complete the contract or ask for changes.</p>
                )
              ) : contract.status === "submitted" ? (
                <>
                  <p className="mt-1 text-sm text-muted-foreground">The freelancer has handed over the finished work.</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="gradient"
                      className="h-11 px-5"
                      disabled={mutation.isPending}
                      onClick={() =>
                        setPending({
                          path: "complete",
                          title: "Complete this contract?",
                          description: `You confirm the work is finished. The contract and the project are closed and ${money(contract.agreed_price)} is recorded as spent. This cannot be undone, and no money moves in DealRush.`,
                          confirm: "Complete contract",
                          done: "Contract completed",
                        })
                      }
                    >
                      Complete contract
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-11 px-5"
                      disabled={mutation.isPending}
                      onClick={() =>
                        setPending({
                          path: "request-changes",
                          title: "Ask for changes before sign-off?",
                          description: "The contract goes back to active so the freelancer can keep working and submit again.",
                          confirm: "Request changes",
                          done: "Changes requested",
                        })
                      }
                    >
                      Request changes
                    </Button>
                  </div>
                </>
              ) : (
                <p className="mt-1 text-sm text-muted-foreground">You can complete the contract once the freelancer hands over the finished work.</p>
              )}
            </div>
          ) : null}
        </section>

        <aside className="space-y-5" aria-label="Contract terms">
          <section className="panel p-4 sm:p-5">
            <h2 className="text-base font-semibold text-foreground">Terms</h2>
            <dl className="mt-3 space-y-3 text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-muted-foreground">Agreed price</dt>
                <dd className="text-xl font-bold tabular-nums text-foreground">{money(contract.agreed_price)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-muted-foreground">Delivery time</dt>
                <dd className="font-semibold tabular-nums text-foreground">{days(contract.delivery_days)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-muted-foreground">Deadline</dt>
                <dd className="text-right">
                  <span className="font-semibold text-foreground">{date(contract.deadline)}</span>
                  {open && left !== null ? (
                    <span className={cn("block text-xs", left < 0 ? "font-medium text-destructive" : left <= 2 ? "font-medium text-warning" : "text-muted-foreground")}>
                      {left < 0 ? `${days(-left)} overdue` : left === 0 ? "Due today" : `${days(left)} left`}
                    </span>
                  ) : null}
                </dd>
              </div>
              {contract.completed_at ? (
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted-foreground">Completed</dt>
                  <dd className="font-semibold text-foreground">{date(contract.completed_at)}</dd>
                </div>
              ) : null}
            </dl>
            <div className="mt-4 space-y-3 border-t border-border pt-4">
              {(
                [
                  ["Client", contract.client],
                  ["Freelancer", contract.freelancer],
                ] as const
              ).map(([label, user]) => (
                <div key={label} className="flex items-center gap-3">
                  <UserAvatar user={user} size="sm" />
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">{label}</p>
                    <p className="truncate text-sm font-medium text-foreground">
                      {user.display_name}
                      {user.id === me.data?.id ? " (you)" : ""}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="flex items-start gap-3 rounded-2xl border border-warning/30 bg-warning-soft p-4" aria-label="About payment">
            <Banknote className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden="true" />
            <div className="text-sm">
              <p className="font-semibold text-foreground">Payment is not processed in DealRush</p>
              <p className="mt-0.5 text-foreground/85">The amounts here are a record of what you agreed and what has been approved. No money is held or moved by the app. Arrange payment directly with each other.</p>
            </div>
          </section>
        </aside>
      </div>

      <ConfirmAction
        open={pending !== null}
        onOpenChange={(next) => (!next ? setPending(null) : undefined)}
        title={pending?.title ?? ""}
        description={pending?.description ?? ""}
        confirmLabel={pending?.confirm ?? "Confirm"}
        busyLabel="Working"
        destructive={pending?.destructive}
        busy={mutation.isPending}
        onConfirm={() => (pending ? mutation.mutate(pending) : undefined)}
      />
    </div>
  );
}
