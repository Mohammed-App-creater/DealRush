"use client";

import { useState } from "react";
import Link from "next/link";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Flag } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { Pagination } from "@/components/app/pagination";
import { StatusBadge } from "@/components/app/status-badge";
import { UserAvatar } from "@/components/app/user-avatar";
import { ConfirmAction } from "@/components/dashboard/confirm-action";
import { FilterTabs, RowsSkeleton } from "@/components/dashboard/shared";
import { Button } from "@/components/ui/button";
import { api, errorMessage, withQuery } from "@/lib/api";
import { dateTime } from "@/lib/format";
import type { Page, Report, ReportStatus } from "@/lib/types";

const PAGE_SIZE = 20;
type Filter = "all" | ReportStatus;
type Action = "resolve" | "dismiss" | "remove-project";

const COPY: Record<Action, { title: string; description: (report: Report) => string; confirm: string; done: string; destructive: boolean }> = {
  resolve: {
    title: "Mark this report as resolved?",
    description: () => "Use this when you have dealt with the problem. The report leaves the open queue.",
    confirm: "Mark resolved",
    done: "Report resolved",
    destructive: false,
  },
  dismiss: {
    title: "Dismiss this report?",
    description: () => "Use this when the report does not need action. The project is left as it is.",
    confirm: "Dismiss report",
    done: "Report dismissed",
    destructive: false,
  },
  "remove-project": {
    title: "Remove the reported project?",
    description: (report) => `"${report.project.title}" disappears from the marketplace and stops taking proposals. The report stays open until you resolve it.`,
    confirm: "Remove project",
    done: "Project removed from the marketplace",
    destructive: true,
  },
};

export function AdminReports() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>("open");
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<{ report: Report; action: Action } | null>(null);

  const query = useQuery({
    queryKey: ["admin", "reports", filter, page],
    queryFn: () => api.get<Page<Report>>(withQuery("/admin/reports", { status: filter === "all" ? undefined : filter, page, page_size: PAGE_SIZE })),
    placeholderData: keepPreviousData,
  });

  const mutation = useMutation({
    mutationFn: ({ report, action }: { report: Report; action: Action }) =>
      action === "remove-project" ? api.post<unknown>(`/admin/projects/${report.project.id}/remove`) : api.post<unknown>(`/admin/reports/${report.id}/${action}`),
    onSuccess: (_result, { action }) => {
      toast.success(COPY[action].done);
      setTarget(null);
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
    },
    onError: (error) => {
      toast.error(errorMessage(error, "That did not work."));
      setTarget(null);
    },
  });

  return (
    <div className="space-y-4">
      <FilterTabs
        label="Filter reports by status"
        value={filter}
        onChange={(value) => {
          setFilter(value);
          setPage(1);
        }}
        options={[
          { value: "open", label: "Open" },
          { value: "resolved", label: "Resolved" },
          { value: "dismissed", label: "Dismissed" },
          { value: "all", label: "All" },
        ]}
      />
      {query.isPending ? (
        <RowsSkeleton rows={4} className="[&>*]:h-28" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.items.length === 0 ? (
        <EmptyState icon={Flag} title={filter === "open" ? "No open reports" : "No reports here"} description={filter === "open" ? "Nothing is waiting for review." : "Try another status."} />
      ) : (
        <>
          <ul className="space-y-3" aria-busy={query.isFetching || undefined}>
            {query.data.items.map((report) => (
              <li key={report.id} className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/projects/${report.project.id}`} className="min-w-0 truncate rounded font-medium text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-indigo-500">
                    {report.project.title}
                  </Link>
                  <StatusBadge status={report.project.status} label={`Project ${report.project.status === "in_progress" ? "in progress" : report.project.status}`} />
                  <span className="ml-auto">
                    <StatusBadge status={report.status} label={`Report ${report.status}`} />
                  </span>
                </div>
                <blockquote className="mt-3 whitespace-pre-wrap break-words rounded-xl bg-muted/60 px-4 py-3 text-sm text-foreground/90">{report.reason}</blockquote>
                <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                    <UserAvatar user={report.reporter} size="xs" />
                    <span className="min-w-0">
                      Reported by <span className="font-medium text-foreground/90">{report.reporter.display_name}</span> ·{" "}
                      <time dateTime={report.created_at} className="whitespace-nowrap">
                        {dateTime(report.created_at)}
                      </time>
                    </span>
                  </p>
                  {report.status === "open" ? (
                    <div className="flex flex-wrap justify-end gap-2">
                      {report.project.status === "open" ? (
                        <Button type="button" variant="destructive" className="h-9" onClick={() => setTarget({ report, action: "remove-project" })}>
                          Remove project
                        </Button>
                      ) : null}
                      <Button type="button" variant="outline" className="h-9" onClick={() => setTarget({ report, action: "dismiss" })}>
                        Dismiss
                      </Button>
                      <Button type="button" className="h-9" onClick={() => setTarget({ report, action: "resolve" })}>
                        Resolve
                      </Button>
                    </div>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
          <Pagination page={page} pageSize={PAGE_SIZE} total={query.data.total} onChange={setPage} />
        </>
      )}

      <ConfirmAction
        open={target !== null}
        onOpenChange={(open) => (!open ? setTarget(null) : undefined)}
        title={target ? COPY[target.action].title : ""}
        description={target ? COPY[target.action].description(target.report) : ""}
        confirmLabel={target ? COPY[target.action].confirm : "Confirm"}
        busyLabel="Working"
        destructive={target ? COPY[target.action].destructive : false}
        busy={mutation.isPending}
        onConfirm={() => (target ? mutation.mutate(target) : undefined)}
      />
    </div>
  );
}
