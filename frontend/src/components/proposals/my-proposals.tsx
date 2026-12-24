"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessagesSquare, Pencil, Search, Send, Undo2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { StatusBadge } from "@/components/app/status-badge";
import { ConfirmAction } from "@/components/dashboard/confirm-action";
import { RoleGate } from "@/components/dashboard/role-gate";
import { routes } from "@/components/dashboard/routes";
import { FilterTabs, RowsSkeleton } from "@/components/dashboard/shared";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage, isApiError, withQuery } from "@/lib/api";
import { budgetRange, days, money, relativeTime } from "@/lib/format";
import type { Page, Proposal, ProposalStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 12;
type Filter = "all" | ProposalStatus;
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "submitted", label: "Submitted" },
  { value: "negotiating", label: "Negotiating" },
  { value: "accepted", label: "Accepted" },
  { value: "rejected", label: "Rejected" },
  { value: "withdrawn", label: "Withdrawn" },
];

const schema = z.object({
  price: z.number("Enter your price in dollars").positive("The price must be more than zero").max(10_000_000, "That is more than this form accepts"),
  delivery_days: z.number("Enter the number of days").int("Whole days only").min(1, "At least 1 day").max(730, "At most 730 days"),
  cover_letter: z.string().trim().min(20, "Write at least 20 characters about how you would do the work").max(5000, "Keep it under 5,000 characters"),
});
type FormValues = z.infer<typeof schema>;

function EditDialog({ proposal, onClose }: { proposal: Proposal; onClose: () => void }) {
  const queryClient = useQueryClient();
  const ids = { price: useId(), days: useId(), letter: useId() };
  const {
    register,
    handleSubmit,
    formState: { errors, isDirty },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    mode: "onTouched",
    defaultValues: { price: proposal.price, delivery_days: proposal.delivery_days, cover_letter: proposal.cover_letter },
  });
  const mutation = useMutation({
    mutationFn: (values: FormValues) => api.patch<Proposal>(`/proposals/${proposal.id}`, values),
    onSuccess: () => {
      toast.success("Proposal updated");
      void queryClient.invalidateQueries({ queryKey: ["proposals"] });
      onClose();
    },
  });
  const serverFields = isApiError(mutation.error) ? mutation.error.fields : undefined;
  const fieldError = (name: keyof FormValues) => errors[name]?.message ?? serverFields?.[name];

  return (
    <Dialog open onOpenChange={(open) => (!open && !mutation.isPending ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit proposal</DialogTitle>
          <DialogDescription>
            {proposal.project.title}. Client budget {budgetRange(proposal.project.budget_min, proposal.project.budget_max)}. You can edit until the client responds.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((values) => mutation.mutate(values))} noValidate className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor={ids.price}>Price (USD)</Label>
              <Input id={ids.price} type="number" inputMode="decimal" step="0.01" min="0" className="h-11 tabular-nums" aria-invalid={fieldError("price") ? true : undefined} aria-describedby={fieldError("price") ? `${ids.price}-e` : undefined} {...register("price", { valueAsNumber: true })} />
              {fieldError("price") ? (
                <p id={`${ids.price}-e`} role="alert" className="text-xs text-destructive">
                  {fieldError("price")}
                </p>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={ids.days}>Delivery (days)</Label>
              <Input id={ids.days} type="number" inputMode="numeric" step="1" min="1" className="h-11 tabular-nums" aria-invalid={fieldError("delivery_days") ? true : undefined} aria-describedby={fieldError("delivery_days") ? `${ids.days}-e` : undefined} {...register("delivery_days", { valueAsNumber: true })} />
              {fieldError("delivery_days") ? (
                <p id={`${ids.days}-e`} role="alert" className="text-xs text-destructive">
                  {fieldError("delivery_days")}
                </p>
              ) : null}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={ids.letter}>Cover letter</Label>
            <Textarea id={ids.letter} rows={7} className="min-h-40" aria-invalid={fieldError("cover_letter") ? true : undefined} aria-describedby={fieldError("cover_letter") ? `${ids.letter}-e` : undefined} {...register("cover_letter")} />
            {fieldError("cover_letter") ? (
              <p id={`${ids.letter}-e`} role="alert" className="text-xs text-destructive">
                {fieldError("cover_letter")}
              </p>
            ) : null}
          </div>
          {mutation.isError && !serverFields ? (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-destructive">
              {errorMessage(mutation.error, "The proposal could not be saved.")}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" className="h-10" onClick={onClose} disabled={mutation.isPending}>
              Cancel
            </Button>
            <Button type="submit" variant="gradient" className="h-10" disabled={mutation.isPending || !isDirty}>
              {mutation.isPending ? "Saving" : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ProposalCard({ proposal, onEdit, onWithdraw }: { proposal: Proposal; onEdit: () => void; onWithdraw: () => void }) {
  const { project } = proposal;
  const position = proposal.price > project.budget_max ? "above" : proposal.price < project.budget_min ? "below" : "within";
  return (
    <li className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <Link href={routes.project(project.id)} className="rounded text-base font-semibold text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-indigo-500">
            {project.title}
          </Link>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Sent {relativeTime(proposal.created_at)}
            {proposal.updated_at !== proposal.created_at ? ` · updated ${relativeTime(proposal.updated_at)}` : ""}
            {project.status !== "open" ? ` · project ${project.status === "in_progress" ? "in progress" : project.status}` : ""}
          </p>
        </div>
        <StatusBadge status={proposal.status} />
      </div>

      <dl className="mt-4 grid grid-cols-3 gap-3 rounded-xl bg-muted/60 p-3 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">Your price</dt>
          <dd className="font-semibold tabular-nums text-foreground">{money(proposal.price)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Delivery</dt>
          <dd className="font-semibold tabular-nums text-foreground">{days(proposal.delivery_days)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Client budget</dt>
          <dd className="font-semibold tabular-nums text-foreground">{budgetRange(project.budget_min, project.budget_max)}</dd>
          <dd className="text-xs text-muted-foreground">You are {position} it</dd>
        </div>
      </dl>

      <p className="mt-3 line-clamp-3 whitespace-pre-wrap break-words text-sm text-foreground/80">{proposal.cover_letter}</p>

      {proposal.status === "submitted" || proposal.negotiation_id ? (
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {proposal.negotiation_id ? (
            <Link href={routes.negotiation(proposal.negotiation_id)} className={cn(buttonVariants({ variant: proposal.status === "negotiating" ? "gradient" : "outline" }), "h-10 px-4")}>
              <MessagesSquare className="size-4" aria-hidden="true" />
              {proposal.status === "negotiating" ? "Open negotiation room" : "View negotiation"}
            </Link>
          ) : null}
          {proposal.status === "submitted" ? (
            <>
              <Button type="button" variant="outline" className="h-10 px-4" onClick={onWithdraw} aria-label={`Withdraw proposal for ${project.title}`}>
                <Undo2 className="size-4" aria-hidden="true" />
                Withdraw
              </Button>
              <Button type="button" variant="outline" className="h-10 px-4" onClick={onEdit} aria-label={`Edit proposal for ${project.title}`}>
                <Pencil className="size-4" aria-hidden="true" />
                Edit
              </Button>
            </>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

export function MyProposals() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Proposal | null>(null);
  const [withdrawing, setWithdrawing] = useState<Proposal | null>(null);

  const query = useQuery({
    queryKey: ["proposals", "mine", filter, page],
    queryFn: () => api.get<Page<Proposal>>(withQuery("/proposals/mine", { status: filter === "all" ? undefined : filter, page, page_size: PAGE_SIZE })),
    placeholderData: keepPreviousData,
  });

  const withdraw = useMutation({
    mutationFn: (proposal: Proposal) => api.post<Proposal>(`/proposals/${proposal.id}/withdraw`),
    onSuccess: () => {
      toast.success("Proposal withdrawn");
      setWithdrawing(null);
      void queryClient.invalidateQueries({ queryKey: ["proposals"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (error) => {
      toast.error(errorMessage(error, "The proposal could not be withdrawn."));
      setWithdrawing(null);
      void queryClient.invalidateQueries({ queryKey: ["proposals"] });
    },
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="My proposals"
        description="Everything you have sent, and where each one stands."
        actions={
          <Link href={routes.browseProjects} className={cn(buttonVariants({ variant: "gradient" }), "h-10 px-4")}>
            <Search className="size-4" aria-hidden="true" />
            Find projects
          </Link>
        }
      />
      <FilterTabs
        label="Filter by status"
        value={filter}
        options={FILTERS}
        onChange={(value) => {
          setFilter(value);
          setPage(1);
        }}
      />
      {query.isPending ? (
        <RowsSkeleton rows={3} className="[&>*]:h-48" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.items.length === 0 ? (
        <EmptyState
          icon={Send}
          title={filter === "all" ? "No proposals yet" : `No ${filter} proposals`}
          description={filter === "all" ? "Find a project that fits and send your price and delivery time." : "Try another status."}
          action={
            filter === "all" ? (
              <Link href={routes.browseProjects} className={cn(buttonVariants({ variant: "gradient" }), "h-10 px-4")}>
                Find projects
              </Link>
            ) : undefined
          }
        />
      ) : (
        <>
          <ul className="grid gap-4 xl:grid-cols-2" aria-busy={query.isFetching || undefined}>
            {query.data.items.map((proposal) => (
              <ProposalCard key={proposal.id} proposal={proposal} onEdit={() => setEditing(proposal)} onWithdraw={() => setWithdrawing(proposal)} />
            ))}
          </ul>
          <Pagination page={page} pageSize={PAGE_SIZE} total={query.data.total} onChange={setPage} />
        </>
      )}

      {editing ? <EditDialog key={editing.id} proposal={editing} onClose={() => setEditing(null)} /> : null}
      <ConfirmAction
        open={withdrawing !== null}
        onOpenChange={(open) => (!open ? setWithdrawing(null) : undefined)}
        title="Withdraw this proposal?"
        description={withdrawing ? `Your proposal for "${withdrawing.project.title}" is taken out of the running. The client will no longer be able to invite or accept it.` : ""}
        confirmLabel="Withdraw proposal"
        busyLabel="Withdrawing"
        cancelLabel="Keep it"
        destructive
        busy={withdraw.isPending}
        onConfirm={() => (withdrawing ? withdraw.mutate(withdrawing) : undefined)}
      />
    </div>
  );
}

export function MyProposalsPage() {
  return <RoleGate allow={["freelancer"]}>{() => <MyProposals />}</RoleGate>;
}
