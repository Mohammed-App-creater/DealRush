"use client";

import { useState } from "react";
import Link from "next/link";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderKanban, Search } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { Pagination } from "@/components/app/pagination";
import { StatusBadge } from "@/components/app/status-badge";
import { ConfirmAction } from "@/components/dashboard/confirm-action";
import { FilterSelect, RowsSkeleton } from "@/components/dashboard/shared";
import { useDebounced } from "@/components/dashboard/use-debounced";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorMessage, withQuery } from "@/lib/api";
import { budgetRange, categoryLabel, date, number } from "@/lib/format";
import type { Page, ProjectStatus, ProjectSummary } from "@/lib/types";

const PAGE_SIZE = 20;
const STATUSES: ProjectStatus[] = ["open", "in_progress", "completed", "cancelled", "removed", "draft"];

export function AdminProjects() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<{ project: ProjectSummary; action: "remove" | "restore" } | null>(null);
  const q = useDebounced(search.trim());

  const query = useQuery({
    queryKey: ["admin", "projects", q, status, page],
    queryFn: () => api.get<Page<ProjectSummary>>(withQuery("/admin/projects", { q, status, page, page_size: PAGE_SIZE })),
    placeholderData: keepPreviousData,
  });

  const mutation = useMutation({
    mutationFn: ({ project, action }: { project: ProjectSummary; action: "remove" | "restore" }) => api.post<unknown>(`/admin/projects/${project.id}/${action}`),
    onSuccess: (_result, { action }) => {
      toast.success(action === "remove" ? "Project removed from the marketplace" : "Project restored");
      setTarget(null);
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
    },
    onError: (error) => {
      toast.error(errorMessage(error, "The project could not be changed."));
      setTarget(null);
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <label htmlFor="admin-project-search" className="sr-only">
            Search projects by title
          </label>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            id="admin-project-search"
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Search by title"
            className="h-10 bg-card pl-9"
          />
        </div>
        <FilterSelect
          id="admin-project-status"
          label="Status"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
          }}
          options={[{ value: "", label: "Any status" }, ...STATUSES.map((value) => ({ value, label: value === "in_progress" ? "In progress" : value.charAt(0).toUpperCase() + value.slice(1) }))]}
        />
      </div>

      {query.isPending ? (
        <RowsSkeleton rows={6} className="[&>*]:h-20" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.items.length === 0 ? (
        <EmptyState icon={FolderKanban} title="No projects match" description="Change the search or the status filter." />
      ) : (
        <>
          <ul className="space-y-3" aria-busy={query.isFetching || undefined}>
            {query.data.items.map((project) => (
              <li key={project.id} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/projects/${project.id}`} className="min-w-0 truncate rounded font-medium text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-indigo-500">
                      {project.title}
                    </Link>
                    <StatusBadge status={project.status} />
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {project.client.display_name} · {categoryLabel(project.category)} · <span className="tabular-nums">{budgetRange(project.budget_min, project.budget_max)}</span> · {number(project.proposal_count)}{" "}
                    {project.proposal_count === 1 ? "proposal" : "proposals"} · posted {date(project.created_at)}
                  </p>
                </div>
                {project.status === "open" ? (
                  <Button type="button" variant="destructive" className="h-9 shrink-0 self-end sm:self-auto" onClick={() => setTarget({ project, action: "remove" })} aria-label={`Remove ${project.title}`}>
                    Remove
                  </Button>
                ) : project.status === "removed" ? (
                  <Button type="button" variant="outline" className="h-9 shrink-0 self-end sm:self-auto" onClick={() => setTarget({ project, action: "restore" })} aria-label={`Restore ${project.title}`}>
                    Restore
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
          <Pagination page={page} pageSize={PAGE_SIZE} total={query.data.total} onChange={setPage} />
        </>
      )}

      <ConfirmAction
        open={target !== null}
        onOpenChange={(open) => (!open ? setTarget(null) : undefined)}
        title={target?.action === "remove" ? "Remove this project?" : "Restore this project?"}
        description={
          target?.action === "remove"
            ? `"${target.project.title}" disappears from the marketplace and stops taking proposals. You can restore it later.`
            : `"${target?.project.title ?? ""}" goes back to open and is listed in the marketplace again.`
        }
        confirmLabel={target?.action === "remove" ? "Remove project" : "Restore project"}
        busyLabel="Working"
        destructive={target?.action === "remove"}
        busy={mutation.isPending}
        onConfirm={() => (target ? mutation.mutate(target) : undefined)}
      />
    </div>
  );
}
