"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ScrollText, Search } from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { Pagination } from "@/components/app/pagination";
import { FilterTabs, RowsSkeleton } from "@/components/dashboard/shared";
import { useDebounced } from "@/components/dashboard/use-debounced";
import { Input } from "@/components/ui/input";
import { api, withQuery } from "@/lib/api";
import { dateTime } from "@/lib/format";
import type { AuditLog, Page } from "@/lib/types";
import { SeverityBadge } from "./severity-badge";

const PAGE_SIZE = 25;
type Severity = "all" | AuditLog["severity"];

function detailText(value: unknown): string {
  if (value === null || value === undefined) return "none";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function Detail({ detail }: { detail: Record<string, unknown> }) {
  const entries = Object.entries(detail ?? {});
  if (entries.length === 0) return null;
  return (
    <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 rounded-lg bg-muted/60 px-3 py-2 font-mono text-xs">
      {entries.map(([key, value]) => (
        <div key={key} className="contents">
          <dt className="text-muted-foreground">{key}</dt>
          <dd className="break-all text-foreground/90">{detailText(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function AdminAudit() {
  const [severity, setSeverity] = useState<Severity>("all");
  const [actionText, setActionText] = useState("");
  const [page, setPage] = useState(1);
  const action = useDebounced(actionText.trim());

  const query = useQuery({
    queryKey: ["admin", "audit", severity, action, page],
    queryFn: () => api.get<Page<AuditLog>>(withQuery("/admin/audit-logs", { severity: severity === "all" ? undefined : severity, action, page, page_size: PAGE_SIZE })),
    placeholderData: keepPreviousData,
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <FilterTabs
          label="Filter by severity"
          value={severity}
          onChange={(value) => {
            setSeverity(value);
            setPage(1);
          }}
          options={[
            { value: "all", label: "All" },
            { value: "info", label: "Info" },
            { value: "warning", label: "Warning" },
            { value: "critical", label: "Critical" },
          ]}
        />
        <div className="relative lg:w-72">
          <label htmlFor="audit-action" className="sr-only">
            Filter by action name
          </label>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            id="audit-action"
            type="search"
            value={actionText}
            onChange={(event) => {
              setActionText(event.target.value);
              setPage(1);
            }}
            placeholder="Action, for example auth.login"
            className="h-10 bg-card pl-9"
          />
        </div>
      </div>

      {query.isPending ? (
        <RowsSkeleton rows={8} className="[&>*]:h-14" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.items.length === 0 ? (
        <EmptyState icon={ScrollText} title="No log entries match" description="Change the severity or the action filter." />
      ) : (
        <>
          <ul className="divide-y divide-border overflow-hidden panel" aria-busy={query.isFetching || undefined}>
            {query.data.items.map((entry) => (
              <li key={entry.id} className="px-4 py-3 sm:px-5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <SeverityBadge severity={entry.severity} />
                  <code className="rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-foreground">{entry.action}</code>
                  <span className="text-foreground/90">{entry.actor ? entry.actor.display_name : "System"}</span>
                  <time dateTime={entry.created_at} className="ml-auto whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                    {dateTime(entry.created_at)}
                  </time>
                </div>
                <p className="mt-1 break-all text-xs text-muted-foreground">
                  {entry.resource_type ? `${entry.resource_type}${entry.resource_id ? ` ${entry.resource_id}` : ""}` : "No resource"}
                  {entry.ip ? ` · IP ${entry.ip}` : ""}
                </p>
                <Detail detail={entry.detail} />
              </li>
            ))}
          </ul>
          <Pagination page={page} pageSize={PAGE_SIZE} total={query.data.total} onChange={setPage} />
        </>
      )}
    </div>
  );
}
