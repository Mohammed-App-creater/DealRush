"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, BadgeCheck, CalendarCheck, CalendarX, FileSignature, Inbox, MessagesSquare, Trophy, Zap } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { StatusBadge } from "@/components/app/status-badge";
import { UserAvatar } from "@/components/app/user-avatar";
import { ConfirmAction } from "@/components/dashboard/confirm-action";
import { routes } from "@/components/dashboard/routes";
import { FilterSelect } from "@/components/dashboard/shared";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { negotiationKeys } from "@/hooks/use-negotiation-room";
import { api, errorMessage, isApiError, withQuery } from "@/lib/api";
import { budgetRange, date, days, money, number } from "@/lib/format";
import type { NegotiationDetail, Page, ProjectDetail, Proposal } from "@/lib/types";
import { cn } from "@/lib/utils";

type Sort = "newest" | "price" | "delivery";
type Action = "invite" | "accept" | "reject";

const DAY_MS = 86_400_000;
const PAGE_SIZE = 50;

/** Where a price sits against the budget band, on a scale shared by every card so they compare at a glance. */
function PriceTrack({ price, budgetMin, budgetMax, scaleMin, scaleMax }: { price: number; budgetMin: number; budgetMax: number; scaleMin: number; scaleMax: number }) {
  const span = Math.max(1, scaleMax - scaleMin);
  const at = (value: number) => `${Math.min(100, Math.max(0, ((value - scaleMin) / span) * 100))}%`;
  return (
    <div className="relative mt-2 h-6" aria-hidden="true">
      <span className="absolute inset-x-0 top-2.5 h-1 rounded-full bg-muted" />
      <span className="absolute top-1.5 h-3 rounded-sm bg-[#d9d6f7]" style={{ left: at(budgetMin), width: `calc(${at(budgetMax)} - ${at(budgetMin)})`, minWidth: 3 }} />
      <span className="absolute top-0 h-6 w-1 -translate-x-1/2 rounded-full bg-[#4f46e5] ring-2 ring-card" style={{ left: at(price) }} />
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-border px-4 py-3 sm:px-5">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}

function Best({ icon: Icon, children }: { icon: typeof Trophy; children: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-xs font-semibold text-success">
      <Icon className="size-3" aria-hidden="true" />
      {children}
    </span>
  );
}

interface CardProps {
  proposal: Proposal;
  project: ProjectDetail;
  scale: { min: number; max: number };
  best: { price: number; delivery: number; record: number };
  several: boolean;
  onAction: (action: Action) => void;
  /** Deadline arithmetic needs "today"; null during the first render so server and client agree. */
  today: number | null;
}

function ProposalColumn({ proposal, project, scale, best, several, onAction, today }: CardProps) {
  const [expanded, setExpanded] = useState(false);
  const { freelancer } = proposal;
  const over = proposal.price - project.budget_max;
  const under = project.budget_min - proposal.price;
  const priceNote = over > 0 ? `${money(over)} over budget` : under > 0 ? `${money(under)} under budget` : "Within budget";
  const deadline = new Date(project.deadline).getTime();
  const finish = today === null ? null : today + proposal.delivery_days * DAY_MS;
  const slack = finish === null ? null : Math.floor((deadline - finish) / DAY_MS);
  const actionable = project.status === "open" && proposal.status === "submitted";
  const long = proposal.cover_letter.length > 260;

  return (
    <li className="panel row-span-6 grid min-w-0 grid-rows-subgrid gap-y-0 overflow-hidden">
      <div className="flex items-start gap-3 p-4 sm:p-5">
        <UserAvatar user={freelancer} size="md" />
        <div className="min-w-0 flex-1">
          <Link href={routes.freelancer(freelancer.id)} className="rounded font-semibold text-foreground underline-offset-4 hover:underline">
            {freelancer.display_name}
          </Link>
          <p className="line-clamp-2 text-sm text-muted-foreground">{freelancer.headline || "No headline"}</p>
        </div>
        <StatusBadge status={proposal.status} />
      </div>

      <dl className="row-span-4 grid grid-rows-subgrid gap-y-0">
        <Fact label="Price">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-2xl font-bold tabular-nums tracking-tight text-foreground">{money(proposal.price)}</span>
            {several && proposal.price === best.price ? <Best icon={Trophy}>Lowest price</Best> : null}
          </div>
          <PriceTrack price={proposal.price} budgetMin={project.budget_min} budgetMax={project.budget_max} scaleMin={scale.min} scaleMax={scale.max} />
          <p className={cn("text-xs", over > 0 ? "font-medium text-warning" : "text-muted-foreground")}>{priceNote}</p>
        </Fact>
        <Fact label="Delivery">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-lg font-semibold tabular-nums text-foreground">{days(proposal.delivery_days)}</span>
            {several && proposal.delivery_days === best.delivery ? <Best icon={Zap}>Fastest</Best> : null}
          </div>
          {slack !== null ? (
            <p className={cn("mt-1 flex items-center gap-1.5 text-xs", slack < 0 ? "font-medium text-warning" : "text-muted-foreground")}>
              {slack < 0 ? <CalendarX className="size-3.5" aria-hidden="true" /> : <CalendarCheck className="size-3.5" aria-hidden="true" />}
              {slack < 0 ? `Starting today, ${days(-slack)} past your deadline` : slack === 0 ? "Starting today, lands on your deadline" : `Starting today, ${days(slack)} before your deadline`}
            </p>
          ) : null}
        </Fact>
        <Fact label="Track record">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={cn("flex items-center gap-1.5 text-sm tabular-nums", freelancer.completed_contracts > 0 ? "font-semibold text-foreground" : "text-muted-foreground")}>
              {freelancer.completed_contracts > 0 ? <BadgeCheck className="size-4 text-primary" aria-hidden="true" /> : null}
              {number(freelancer.completed_contracts)} completed {freelancer.completed_contracts === 1 ? "contract" : "contracts"}
            </span>
            {several && best.record > 0 && freelancer.completed_contracts === best.record ? <Best icon={Trophy}>Most experience here</Best> : null}
          </div>
        </Fact>
        <Fact label="Cover letter">
          <p className={cn("break-words text-sm leading-relaxed text-foreground/85", !expanded && long ? "line-clamp-5" : "whitespace-pre-wrap")}>{proposal.cover_letter}</p>
          {long ? (
            <button type="button" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded} className="mt-1 rounded text-sm font-medium text-primary underline-offset-4 hover:underline">
              {expanded ? "Show less" : "Read all"}
              <span className="sr-only"> of {freelancer.display_name}&apos;s cover letter</span>
            </button>
          ) : null}
          <p className="mt-2 text-xs text-muted-foreground">Sent {date(proposal.created_at)}</p>
        </Fact>
      </dl>

      <div className="flex flex-col justify-end gap-2 border-t border-border bg-muted/40 p-4 sm:px-5">
        {actionable ? (
          <>
            <Button type="button" variant="gradient" className="h-11" onClick={() => onAction("invite")} aria-label={`Invite ${freelancer.display_name} to negotiate`}>
              <MessagesSquare className="size-4" aria-hidden="true" />
              Invite to negotiate
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="outline" className="h-10" onClick={() => onAction("accept")} aria-label={`Accept ${freelancer.display_name}'s terms`}>
                Accept terms
              </Button>
              <Button type="button" variant="outline" className="h-10 text-destructive hover:text-destructive" onClick={() => onAction("reject")} aria-label={`Reject ${freelancer.display_name}'s proposal`}>
                Reject
              </Button>
            </div>
          </>
        ) : proposal.status === "accepted" && project.contract_id ? (
          <Link href={routes.contract(project.contract_id)} className={cn(buttonVariants({ variant: "gradient" }), "h-11")}>
            <FileSignature className="size-4" aria-hidden="true" />
            Open contract
          </Link>
        ) : proposal.negotiation_id ? (
          <Link href={routes.negotiation(proposal.negotiation_id)} className={cn(buttonVariants({ variant: proposal.status === "negotiating" ? "gradient" : "outline" }), "h-11")}>
            <MessagesSquare className="size-4" aria-hidden="true" />
            {proposal.status === "negotiating" ? "Open negotiation room" : "View negotiation"}
          </Link>
        ) : (
          <p className="py-2 text-center text-sm text-muted-foreground">
            {proposal.status === "submitted" ? "This project is no longer open, so the proposal cannot be acted on." : "No actions for this proposal."}
          </p>
        )}
      </div>
    </li>
  );
}

const CONFIRM: Record<Action, { title: (name: string) => string; body: (p: Proposal) => string; confirm: string; destructive: boolean }> = {
  invite: {
    title: (name) => `Invite ${name} to negotiate?`,
    body: (p) => `A negotiation room opens with a time limit. You can chat live and trade offers, starting from their ${money(p.price)} in ${days(p.delivery_days)}. Nothing is agreed until both of you accept a final offer.`,
    confirm: "Open negotiation room",
    destructive: false,
  },
  accept: {
    title: (name) => `Accept ${name}'s terms?`,
    body: (p) => `This sends a final offer at ${money(p.price)} in ${days(p.delivery_days)} with your acceptance already recorded. The contract is created as soon as they accept it too, and the other proposals are then closed.`,
    confirm: "Accept and send final offer",
    destructive: false,
  },
  reject: {
    title: (name) => `Reject ${name}'s proposal?`,
    body: () => "They are told the proposal was not chosen. This cannot be undone.",
    confirm: "Reject proposal",
    destructive: true,
  },
};

export function CompareProposals({ projectId }: { projectId: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [sort, setSort] = useState<Sort>("price");
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<{ proposal: Proposal; action: Action } | null>(null);
  // Read the clock once, after mount.
  const [today] = useState<number | null>(() => (typeof window === "undefined" ? null : Date.now()));

  const project = useQuery({ queryKey: ["projects", "detail", projectId], queryFn: () => api.get<ProjectDetail>(`/projects/${projectId}`) });
  const proposals = useQuery({
    queryKey: ["proposals", "project", projectId, sort, page],
    queryFn: () => api.get<Page<Proposal>>(withQuery(`/projects/${projectId}/proposals`, { sort, page, page_size: PAGE_SIZE })),
    placeholderData: (previous) => previous,
    refetchInterval: 30_000,
  });

  const mutation = useMutation({
    mutationFn: ({ proposal, action }: { proposal: Proposal; action: Action }) => api.post<NegotiationDetail | Proposal>(`/proposals/${proposal.id}/${action}`),
    onSuccess: (result, { action, proposal }) => {
      setTarget(null);
      void queryClient.invalidateQueries({ queryKey: ["proposals"] });
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
      void queryClient.invalidateQueries({ queryKey: negotiationKeys.all });
      if (action === "reject") {
        toast.success(`${proposal.freelancer.display_name}'s proposal was rejected`);
        return;
      }
      toast.success(action === "invite" ? "Negotiation room opened" : "Final offer sent. Waiting for the freelancer to accept.");
      if ("offers" in result) {
        queryClient.setQueryData(negotiationKeys.detail(result.id), result);
        router.push(routes.negotiation(result.id));
      }
    },
    onError: (error) => {
      toast.error(errorMessage(error, "That did not work. The proposal may have changed."));
      setTarget(null);
      void queryClient.invalidateQueries({ queryKey: ["proposals"] });
    },
  });

  const back = (
    <Link href={routes.project(projectId)} className="inline-flex items-center gap-1.5 rounded font-medium hover:text-foreground">
      <ArrowLeft className="size-4" aria-hidden="true" />
      Back to project
    </Link>
  );

  if (project.isPending || proposals.isPending) {
    return (
      <div className="space-y-5" aria-busy="true" aria-label="Loading proposals">
        <Skeleton className="h-16 w-full max-w-xl" />
        <Skeleton className="h-20 w-full rounded-2xl" />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-[30rem] rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }
  const error = project.error ?? proposals.error;
  if (error || !project.data || !proposals.data) {
    const hidden = isApiError(error) && (error.status === 403 || error.status === 404);
    return (
      <div className="space-y-5">
        <PageHeader title="Proposals" eyebrow={back} />
        <div className="panel">
          {hidden ? (
            <EmptyState icon={Inbox} title="These proposals are not available" description="Only the client who owns the project can compare its proposals." />
          ) : (
            <ErrorState error={error} onRetry={() => void Promise.all([project.refetch(), proposals.refetch()])} />
          )}
        </div>
      </div>
    );
  }

  const data = project.data;
  const items = proposals.data.items;
  const total = proposals.data.total;
  // With more than one page, the figures below describe the proposals shown, not all of them.
  const paged = total > items.length;
  const live = items.filter((p) => p.status !== "withdrawn" && p.status !== "rejected");
  const pool = live.length > 0 ? live : items;
  const prices = pool.map((p) => p.price);
  const best = {
    price: Math.min(...prices),
    delivery: Math.min(...pool.map((p) => p.delivery_days)),
    record: Math.max(...pool.map((p) => p.freelancer.completed_contracts)),
  };
  const allPrices = items.map((p) => p.price);
  const low = Math.min(data.budget_min, ...allPrices);
  const high = Math.max(data.budget_max, ...allPrices);
  const pad = Math.max(1, (high - low) * 0.06);
  const scale = { min: Math.max(0, low - pad), max: high + pad };
  const average = prices.length ? prices.reduce((sum, value) => sum + value, 0) / prices.length : 0;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={back}
        title={
          <>
            Compare proposals <span className="sr-only">for {data.title}</span>
          </>
        }
        description={data.title}
        actions={
          <FilterSelect
            id="proposal-sort"
            label="Sort by"
            value={sort}
            onChange={(event) => {
              setSort(event.target.value as Sort);
              setPage(1);
            }}
            options={[
              { value: "price", label: "Lowest price" },
              { value: "delivery", label: "Fastest delivery" },
              { value: "newest", label: "Newest" },
            ]}
          />
        }
      />

      <div className="panel space-y-4 p-4 sm:p-5">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-4 lg:grid-cols-5">
        <div>
          <dt className="text-xs text-muted-foreground">Your budget</dt>
          <dd className="font-semibold tabular-nums text-foreground">{budgetRange(data.budget_min, data.budget_max)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Deadline</dt>
          <dd className="font-semibold text-foreground">{date(data.deadline)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Proposals</dt>
          <dd className="font-semibold tabular-nums text-foreground">
            {number(total)}
            {!paged && live.length !== items.length ? <span className="font-normal text-muted-foreground"> ({number(live.length)} still in play)</span> : null}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Price range{paged ? " (this page)" : ""}</dt>
          <dd className="font-semibold tabular-nums text-foreground">{prices.length ? budgetRange(Math.min(...prices), Math.max(...prices)) : "None yet"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Average price{paged ? " (this page)" : ""}</dt>
          <dd className="font-semibold tabular-nums text-foreground">{prices.length ? money(Math.round(average)) : "None yet"}</dd>
        </div>
      </dl>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-5 rounded-sm bg-[#d9d6f7]" aria-hidden="true" />
            Your budget range
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-4 w-1 rounded-full bg-[#4f46e5]" aria-hidden="true" />
            Proposed price, same scale on every card
          </span>
          <StatusBadge status={data.status} label={`Project ${data.status === "in_progress" ? "in progress" : data.status}`} />
        </div>
      </div>

      {paged ? (
        <p className="text-sm text-muted-foreground">
          Showing {number(items.length)} of {number(total)} proposals. The price range, the average and the &quot;lowest price&quot;, &quot;fastest&quot; and &quot;most experience&quot; marks compare the proposals on this page only.
        </p>
      ) : null}

      {items.length === 0 ? (
        <div className="panel">
          <EmptyState
            icon={Inbox}
            title="No proposals yet"
            description={data.status === "open" ? "Freelancers can send proposals while the project is open. You will get a notification for each one." : "This project is not open, so it is not taking proposals."}
          />
        </div>
      ) : (
        <>
        <ul className="grid items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3" aria-busy={proposals.isFetching || undefined}>
          {items.map((proposal) => (
            <ProposalColumn key={proposal.id} proposal={proposal} project={data} scale={scale} best={best} several={pool.length > 1 && pool.includes(proposal)} today={today} onAction={(action) => setTarget({ proposal, action })} />
          ))}
        </ul>
          <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />
        </>
      )}

      <ConfirmAction
        open={target !== null}
        onOpenChange={(open) => (!open ? setTarget(null) : undefined)}
        title={target ? CONFIRM[target.action].title(target.proposal.freelancer.display_name) : ""}
        description={target ? CONFIRM[target.action].body(target.proposal) : ""}
        confirmLabel={target ? CONFIRM[target.action].confirm : "Confirm"}
        busyLabel="Working"
        destructive={target ? CONFIRM[target.action].destructive : false}
        busy={mutation.isPending}
        onConfirm={() => (target ? mutation.mutate(target) : undefined)}
      />
    </div>
  );
}

