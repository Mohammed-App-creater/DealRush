"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, FolderKanban, Handshake, ShieldAlert, UserX, Users } from "lucide-react";
import { ErrorState } from "@/components/app/error-state";
import { StatCard } from "@/components/app/stat-card";
import { DashboardBarChart, RankedBars } from "@/components/dashboard/bar-chart";
import { Panel, SkeletonPanel, statCardClass, viewAllClass } from "@/components/dashboard/shared";
import { api } from "@/lib/api";
import { CATEGORIES, categoryLabel, number, relativeTime, statusLabel } from "@/lib/format";
import type { AdminDashboard } from "@/lib/types";
import { SeverityBadge } from "./severity-badge";

function shortDay(label: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(label)) return label;
  const day = new Date(label);
  return `${new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(day)} ${day.getUTCDate()}`;
}

/** The API sends category names in title case; the rest of the app writes them in sentence case. */
function sentenceCategory(label: string): string {
  return CATEGORIES.find((item) => item.label.toLowerCase() === label.toLowerCase())?.label ?? categoryLabel(label);
}

export function AdminOverview() {
  const query = useQuery({ queryKey: ["admin", "dashboard"], queryFn: () => api.get<AdminDashboard>("/admin/dashboard"), refetchInterval: 60_000 });

  if (query.isPending) {
    return (
      <div className="space-y-5" aria-busy="true" aria-label="Loading overview">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }, (_, i) => (
            <SkeletonPanel key={i} className="h-36" />
          ))}
        </div>
        <div className="grid gap-5 lg:grid-cols-2">
          <SkeletonPanel className="h-80" lines={0} />
          <SkeletonPanel className="h-80" lines={6} />
        </div>
      </div>
    );
  }
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const data = query.data;
  const signups = data.signups_by_day.reduce((sum, point) => sum + point.value, 0);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard className={statCardClass} label="Users" value={number(data.total_users)} icon={Users} hint="All accounts" />
        <StatCard className={statCardClass} label="Projects" value={number(data.total_projects)} icon={FolderKanban} hint="Every status" />
        <StatCard className={statCardClass} label="Active negotiations" value={number(data.active_negotiations)} icon={Handshake} hint="Rooms open now" />
        <StatCard className={statCardClass} label="Completed contracts" value={number(data.completed_contracts)} icon={BadgeCheck} hint="Signed off" />
        <StatCard className={statCardClass} label="Suspended users" value={number(data.suspended_users)} icon={UserX} hint="Cannot sign in" />
        <StatCard className={statCardClass} label="Security events" value={number(data.security_events)} icon={ShieldAlert} hint="Last 7 days" />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="New accounts" description={`${number(signups)} sign-ups in the last 7 days`}>
          <DashboardBarChart data={data.signups_by_day} seriesLabel="sign-ups" format="count" height={200} formatLabel={shortDay} summary={`New accounts per day over the last 7 days, ${number(signups)} in total.`} />
        </Panel>
        <Panel title="Projects by category">
          <RankedBars
            format="count"
            emptyText="No projects yet"
            rows={data.projects_by_category
              .map((point) => ({ key: point.label, label: sentenceCategory(point.label), value: point.value }))
              .sort((a, b) => b.value - a.value)}
          />
        </Panel>
      </div>

      <Panel
        title="Recent activity"
        description="Latest entries from the audit log"
        action={
          <Link href="/admin/audit-logs" className={viewAllClass}>
            Open audit log
          </Link>
        }
      >
        {data.recent_activity.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Nothing has been logged yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {data.recent_activity.map((entry) => (
              <li key={entry.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
                <SeverityBadge severity={entry.severity} />
                <span className="font-medium text-foreground">{statusLabel(entry.action.replaceAll(".", " "))}</span>
                <span className="text-muted-foreground">{entry.actor ? entry.actor.display_name : "System"}</span>
                <time dateTime={entry.created_at} className="ml-auto text-xs text-muted-foreground">
                  {relativeTime(entry.created_at)}
                </time>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
