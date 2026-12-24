"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, FolderKanban, FolderOpen, Handshake, Inbox, Plus, Wallet } from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { PageHeader } from "@/components/app/page-header";
import { StatCard } from "@/components/app/stat-card";
import { StatusBadge } from "@/components/app/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { budgetRange, categoryLabel, date, money, number } from "@/lib/format";
import type { ClientDashboard as ClientDashboardData } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ActivityFeed } from "./activity-feed";
import { DashboardBarChart } from "./bar-chart";
import { DashboardSkeleton } from "./dashboard-skeleton";
import { HighlightCard } from "./highlight-card";
import { routes } from "./routes";
import { Panel, statCardClass, viewAllClass } from "./shared";

function shortDay(label: string): string {
  // The API sends ISO dates for the last seven days; anything else is shown as is.
  if (!/^\d{4}-\d{2}-\d{2}/.test(label)) return label;
  const day = new Date(label);
  return `${new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(day)} ${day.getUTCDate()}`;
}

function ProjectPerformance({ rows }: { rows: ClientDashboardData["project_performance"] }) {
  if (rows.length === 0) {
    return <p className="rounded-xl bg-muted/50 px-4 py-8 text-center text-sm text-muted-foreground">Publish a project to see how proposals compare with your budget.</p>;
  }
  return (
    <ul className="space-y-4">
      {rows.map((row) => {
        const scale = Math.max(row.budget_max, row.avg_price) * 1.08 || 1;
        const over = row.avg_price > row.budget_max;
        const difference = Math.abs(row.avg_price - row.budget_max);
        return (
          <li key={row.project_id}>
            <div className="flex items-baseline justify-between gap-3">
              <Link href={routes.projectProposals(row.project_id)} className="min-w-0 truncate rounded text-sm font-medium text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-indigo-500">
                {row.title}
              </Link>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                {number(row.proposals)} {row.proposals === 1 ? "proposal" : "proposals"}
              </span>
            </div>
            {row.proposals > 0 ? (
              <>
                <div className="relative mt-2 h-2.5 rounded-r bg-muted" aria-hidden="true">
                  <span className="block h-full rounded-r bg-[#5b4be0]" style={{ width: `${(row.avg_price / scale) * 100}%` }} />
                  <span className="absolute -top-1 h-[18px] w-0.5 bg-slate-700" style={{ left: `${(row.budget_max / scale) * 100}%` }} />
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Average proposal <span className="font-medium tabular-nums text-foreground">{money(Math.round(row.avg_price))}</span>, budget ceiling{" "}
                  <span className="font-medium tabular-nums text-foreground">{money(row.budget_max)}</span>
                  {difference >= 1 ? ` (${money(Math.round(difference))} ${over ? "over" : "under"})` : " (on budget)"}
                </p>
              </>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">No proposals yet. Budget ceiling {money(row.budget_max)}.</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function ClientDashboard() {
  const query = useQuery({ queryKey: ["dashboard", "client"], queryFn: () => api.get<ClientDashboardData>("/dashboard/client") });

  const header = (
    <PageHeader
      title="Dashboard"
      description="Your projects, the proposals competing for them and the deals in motion."
      actions={
        <Link href={routes.newProject} className={cn(buttonVariants({ variant: "gradient" }), "h-10 px-4")}>
          <Plus className="size-4" aria-hidden="true" />
          Post a project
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
  const proposalsThisWeek = data.proposals_by_day.reduce((sum, point) => sum + point.value, 0);

  return (
    <div className="space-y-5">
      {header}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="@container min-w-0 space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:gap-4 @min-[44rem]:grid-cols-4">
            <StatCard className={statCardClass} label="Total projects" value={number(data.total_projects)} icon={FolderKanban} hint="Drafts, open and finished" />
            <StatCard className={statCardClass} label="Proposals received" value={number(data.total_proposals)} icon={Inbox} hint="Across all your projects" />
            <StatCard className={statCardClass} label="Completed contracts" value={number(data.completed_contracts)} icon={BadgeCheck} hint="Work you signed off" />
            <StatCard className={statCardClass} label="Total spent" value={money(data.total_spent)} icon={Wallet} hint="Recorded, not paid in the app" />
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-1">
              <HighlightCard label="Active projects" value={number(data.active_projects)} hint="Open or in progress" href={routes.myProjects} linkLabel="Manage" icon={FolderOpen} />
              <HighlightCard label="Active negotiations" value={number(data.active_negotiations)} hint="Rooms on the clock" href={routes.negotiations} linkLabel="Open" icon={Handshake} />
            </div>
            <Panel title="Proposals received" description={`${number(proposalsThisWeek)} in the last 7 days`}>
              <DashboardBarChart
                data={data.proposals_by_day}
                seriesLabel="proposals"
                format="count"
                formatLabel={shortDay}
                summary={`Proposals received per day over the last 7 days, ${number(proposalsThisWeek)} in total.`}
              />
            </Panel>
          </div>

          <Panel
            title="Recent projects"
            action={
              <Link href={routes.myProjects} className={viewAllClass}>
                View all
              </Link>
            }
            bodyClassName="px-0 pb-2"
          >
            {data.recent_projects.length === 0 ? (
              <div className="px-5 pb-3">
                <EmptyState
                  icon={FolderKanban}
                  title="No projects yet"
                  description="Post your first project and freelancers can start competing for it."
                  action={
                    <Link href={routes.newProject} className={cn(buttonVariants({ variant: "gradient" }), "h-10 px-4")}>
                      Post a project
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
                        <TableHead>Budget</TableHead>
                        <TableHead className="text-right">Proposals</TableHead>
                        <TableHead className="@max-[44rem]:hidden">Deadline</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="pr-5 text-right">
                          <span className="sr-only">Actions</span>
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.recent_projects.map((project) => (
                        <TableRow key={project.id}>
                          <TableCell className="max-w-44 pl-5 @min-[48rem]:max-w-64">
                            <Link href={routes.project(project.id)} className="block truncate rounded font-medium text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-indigo-500">
                              {project.title}
                            </Link>
                            <span className="text-xs text-muted-foreground">{categoryLabel(project.category)}</span>
                          </TableCell>
                          <TableCell className="tabular-nums">{budgetRange(project.budget_min, project.budget_max)}</TableCell>
                          <TableCell className="text-right tabular-nums">{number(project.proposal_count)}</TableCell>
                          <TableCell className="@max-[44rem]:hidden whitespace-nowrap">{date(project.deadline)}</TableCell>
                          <TableCell>
                            <StatusBadge status={project.status} />
                          </TableCell>
                          <TableCell className="pr-5 text-right">
                            <Link href={routes.projectProposals(project.id)} className={viewAllClass} aria-label={`Compare proposals for ${project.title}`}>
                              Compare
                            </Link>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <ul className="divide-y divide-border md:hidden">
                  {data.recent_projects.map((project) => (
                    <li key={project.id} className="px-5 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <Link href={routes.project(project.id)} className="min-w-0 rounded font-medium text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-indigo-500">
                          {project.title}
                        </Link>
                        <StatusBadge status={project.status} />
                      </div>
                      <p className="mt-1 text-sm tabular-nums text-muted-foreground">
                        {budgetRange(project.budget_min, project.budget_max)} · due {date(project.deadline)}
                      </p>
                      <Link href={routes.projectProposals(project.id)} className={cn(viewAllClass, "mt-1 inline-block")}>
                        {number(project.proposal_count)} {project.proposal_count === 1 ? "proposal" : "proposals"}, compare
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Panel>
        </div>

        <aside className="grid content-start gap-5 md:grid-cols-2 xl:grid-cols-1" aria-label="Performance and activity">
          <Panel title="Proposals against budget" description="Average proposal price per project. The line marks your budget ceiling.">
            <ProjectPerformance rows={data.project_performance} />
          </Panel>
          <Panel title="Recent activity">
            <ActivityFeed items={data.recent_activity} />
          </Panel>
        </aside>
      </div>
    </div>
  );
}
