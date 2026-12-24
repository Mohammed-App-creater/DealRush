"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, FileSignature, Handshake, MessagesSquare, Search, Send, Telescope, Wallet } from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { PageHeader } from "@/components/app/page-header";
import { StatCard } from "@/components/app/stat-card";
import { StatusBadge } from "@/components/app/status-badge";
import { UserAvatar } from "@/components/app/user-avatar";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { budgetRange, days, money, number, relativeTime } from "@/lib/format";
import type { FreelancerDashboard as FreelancerDashboardData, Me } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ActivityFeed } from "./activity-feed";
import { DashboardBarChart } from "./bar-chart";
import { DashboardSkeleton } from "./dashboard-skeleton";
import { HighlightCard } from "./highlight-card";
import { routes } from "./routes";
import { Panel, statCardClass, viewAllClass } from "./shared";

function shortMonth(label: string): string {
  // "2026-07" or an ISO date becomes "Jul"; anything else is shown as is.
  const match = /^(\d{4})-(\d{2})/.exec(label);
  if (!match) return label;
  return new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1)));
}

function RecentMessages({ items, myId }: { items: FreelancerDashboardData["recent_messages"]; myId: string }) {
  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-6 text-center">
        <span className="flex size-10 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
          <MessagesSquare className="size-4" aria-hidden="true" />
        </span>
        <p className="text-sm text-muted-foreground">Messages from negotiation rooms show up here.</p>
      </div>
    );
  }
  return (
    <ul className="-mx-2">
      {items.map((item) => (
        <li key={item.message.id}>
          <Link
            href={routes.negotiation(item.negotiation_id)}
            className="flex items-start gap-3 rounded-xl px-2 py-2.5 outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-indigo-500 motion-reduce:transition-none"
          >
            <UserAvatar user={item.message.sender} size="md" />
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className="truncate text-sm font-semibold text-foreground">{item.message.sender.id === myId ? "You" : item.message.sender.display_name}</span>
                <time dateTime={item.message.created_at} className="shrink-0 text-xs text-muted-foreground">
                  {relativeTime(item.message.created_at)}
                </time>
              </span>
              <span className="block truncate text-xs text-muted-foreground">{item.project_title}</span>
              <span className="mt-0.5 line-clamp-2 break-words text-sm text-foreground/80">{item.message.body}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function FreelancerDashboard({ me }: { me: Me }) {
  const query = useQuery({ queryKey: ["dashboard", "freelancer"], queryFn: () => api.get<FreelancerDashboardData>("/dashboard/freelancer") });

  const header = (
    <PageHeader
      title="Dashboard"
      description="Your proposals, the rooms you are negotiating in and what you have earned."
      actions={
        <Link href={routes.browseProjects} className={cn(buttonVariants({ variant: "gradient" }), "h-10 px-4")}>
          <Search className="size-4" aria-hidden="true" />
          Find projects
        </Link>
      }
    />
  );

  if (query.isPending) return <DashboardSkeleton header={header} />;
  if (query.isError)
    return (
      <div className="space-y-5">
        {header}
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );

  const data = query.data;
  const earnedInWindow = data.earnings_by_month.reduce((sum, point) => sum + point.value, 0);

  return (
    <div className="space-y-5">
      {header}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="@container min-w-0 space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:gap-4 @min-[44rem]:grid-cols-4">
            <StatCard className={statCardClass} label="Available projects" value={number(data.available_projects)} icon={Telescope} hint="Open for proposals now" />
            <StatCard className={statCardClass} label="Submitted proposals" value={number(data.submitted_proposals)} icon={Send} hint="Waiting for the client" />
            <StatCard className={statCardClass} label="Completed projects" value={number(data.completed_projects)} icon={BadgeCheck} hint="Signed off by clients" />
            <StatCard className={statCardClass} label="Total earnings" value={money(data.total_earnings)} icon={Wallet} hint="Recorded, not paid in the app" />
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-1">
              <HighlightCard label="Pending negotiations" value={number(data.pending_negotiations)} hint="Rooms on the clock" href={routes.negotiations} linkLabel="Open" icon={Handshake} />
              <HighlightCard label="Active contracts" value={number(data.active_contracts)} hint="Work in delivery" href={routes.contracts} linkLabel="View" icon={FileSignature} />
            </div>
            <Panel title="Earnings" description={`${money(earnedInWindow)} from completed contracts in the last 6 months`}>
              <DashboardBarChart
                data={data.earnings_by_month}
                seriesLabel="earned"
                format="money"
                formatLabel={shortMonth}
                summary={`Earnings from completed contracts per month over the last 6 months, ${money(earnedInWindow)} in total.`}
              />
            </Panel>
          </div>

          <Panel
            title="Recent proposals"
            action={
              <Link href={routes.proposals} className={viewAllClass}>
                View all
              </Link>
            }
            bodyClassName="px-0 pb-2"
          >
            {data.recent_proposals.length === 0 ? (
              <div className="px-5 pb-3">
                <EmptyState
                  icon={Send}
                  title="No proposals yet"
                  description="Find a project that fits and send your price and delivery time."
                  action={
                    <Link href={routes.browseProjects} className={cn(buttonVariants({ variant: "gradient" }), "h-10 px-4")}>
                      Find projects
                    </Link>
                  }
                />
              </div>
            ) : (
              <>
                <div className="@container hidden md:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="pl-5">Project</TableHead>
                        <TableHead className="text-right">Your price</TableHead>
                        <TableHead>Delivery</TableHead>
                        <TableHead className="@max-[44rem]:hidden">Updated</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="pr-5 text-right">
                          <span className="sr-only">Actions</span>
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.recent_proposals.map((proposal) => (
                        <TableRow key={proposal.id}>
                          <TableCell className="max-w-44 pl-5 @min-[48rem]:max-w-64">
                            <Link href={routes.project(proposal.project.id)} className="block truncate rounded font-medium text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-indigo-500">
                              {proposal.project.title}
                            </Link>
                            <span className="text-xs tabular-nums text-muted-foreground">Budget {budgetRange(proposal.project.budget_min, proposal.project.budget_max)}</span>
                          </TableCell>
                          <TableCell className="text-right font-medium tabular-nums">{money(proposal.price)}</TableCell>
                          <TableCell className="whitespace-nowrap tabular-nums">{days(proposal.delivery_days)}</TableCell>
                          <TableCell className="@max-[44rem]:hidden whitespace-nowrap text-muted-foreground">{relativeTime(proposal.updated_at)}</TableCell>
                          <TableCell>
                            <StatusBadge status={proposal.status} />
                          </TableCell>
                          <TableCell className="pr-5 text-right">
                            {proposal.negotiation_id ? (
                              <Link href={routes.negotiation(proposal.negotiation_id)} className={viewAllClass} aria-label={`Open negotiation for ${proposal.project.title}`}>
                                Open room
                              </Link>
                            ) : null}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <ul className="divide-y divide-border md:hidden">
                  {data.recent_proposals.map((proposal) => (
                    <li key={proposal.id} className="px-5 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <Link href={routes.project(proposal.project.id)} className="min-w-0 rounded font-medium text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-indigo-500">
                          {proposal.project.title}
                        </Link>
                        <StatusBadge status={proposal.status} />
                      </div>
                      <p className="mt-1 text-sm tabular-nums text-muted-foreground">
                        {money(proposal.price)} · {days(proposal.delivery_days)} · {relativeTime(proposal.updated_at)}
                      </p>
                      {proposal.negotiation_id ? (
                        <Link href={routes.negotiation(proposal.negotiation_id)} className={cn(viewAllClass, "mt-1 inline-block")}>
                          Open room
                        </Link>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Panel>
        </div>

        <aside className="grid content-start gap-5 md:grid-cols-2 xl:grid-cols-1" aria-label="Messages and activity">
          <Panel
            title="Recent messages"
            action={
              <Link href={routes.negotiations} className={viewAllClass}>
                View all
              </Link>
            }
          >
            <RecentMessages items={data.recent_messages} myId={me.id} />
          </Panel>
          <Panel title="Recent activity">
            <ActivityFeed items={data.recent_activity} />
          </Panel>
        </aside>
      </div>
    </div>
  );
}
