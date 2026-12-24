"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CalendarDays, FileText, FolderPlus, Pencil, PlusCircle } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, withQuery } from "@/lib/api";
import { useMe } from "@/lib/auth";
import { budgetRange, categoryLabel, date, statusLabel } from "@/lib/format";
import type { Page, ProjectStatus, ProjectSummary } from "@/lib/types";
import { cn } from "@/lib/utils";
import { OnlyRole } from "./role-notice";

const STATUSES: ProjectStatus[] = ["draft", "open", "in_progress", "completed", "cancelled"];
const PAGE_SIZE = 10;

function Row({ project }: { project: ProjectSummary }) {
  const editable = project.status === "draft" || project.status === "open";
  return (
    <li className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={project.status} />
          <span className="text-xs text-muted-foreground">{categoryLabel(project.category)}</span>
        </div>
        <h2 className="mt-2 line-clamp-2 text-base font-bold text-foreground lg:line-clamp-1">
          <Link href={`/projects/${project.id}`} className="rounded hover:text-primary">{project.title}</Link>
        </h2>
        <dl className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
          <div className="flex gap-1.5">
            <dt className="sr-only">Budget</dt>
            <dd className="tabular font-semibold text-primary">{budgetRange(project.budget_min, project.budget_max)}</dd>
          </div>
          <div className="flex items-center gap-1.5">
            <CalendarDays aria-hidden className="size-3.5" />
            <dt className="sr-only">Deadline</dt>
            <dd>Due {date(project.deadline)}</dd>
          </div>
          <div className="flex items-center gap-1.5">
            <FileText aria-hidden className="size-3.5" />
            <dt className="sr-only">Proposals</dt>
            <dd className="tabular">{project.proposal_count} {project.proposal_count === 1 ? "proposal" : "proposals"}</dd>
          </div>
        </dl>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {project.status !== "draft" ? (
          <Button asChild size="sm" variant={project.status === "open" && project.proposal_count > 0 ? "gradient" : "outline"}>
            <Link href={`/projects/${project.id}/proposals`}>
              <FileText aria-hidden />
              Proposals<span className="sr-only"> for {project.title}</span>
            </Link>
          </Button>
        ) : null}
        {editable ? (
          <Button asChild size="sm" variant="outline">
            <Link href={`/projects/${project.id}/edit`}>
              <Pencil aria-hidden />
              Edit<span className="sr-only"> {project.title}</span>
            </Link>
          </Button>
        ) : null}
        <Button asChild size="sm" variant="ghost">
          <Link href={`/projects/${project.id}`}>
            {project.status === "draft" ? "Review and publish" : "View"}
            <span className="sr-only"> {project.title}</span>
          </Link>
        </Button>
      </div>
    </li>
  );
}

function List() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const rawStatus = params.get("status");
  const status = STATUSES.includes(rawStatus as ProjectStatus) ? (rawStatus as ProjectStatus) : "";
  const rawPage = Number(params.get("page"));
  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;

  function go(next: { status?: string; page?: number }) {
    const search = new URLSearchParams();
    const nextStatus = next.status ?? status;
    const nextPage = next.page ?? 1;
    if (nextStatus) search.set("status", nextStatus);
    if (nextPage > 1) search.set("page", String(nextPage));
    const qs = search.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  const query = useQuery({
    queryKey: ["projects", "mine", status, page],
    queryFn: ({ signal }) => api.get<Page<ProjectSummary>>(withQuery("/projects/mine", { status, page, page_size: PAGE_SIZE }), signal),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <nav aria-label="Filter by status" className="mb-4 overflow-x-auto">
        <ul className="flex w-max gap-1 rounded-xl bg-card p-1 shadow-panel ring-1 ring-border/70">
          {[{ value: "", label: "All" }, ...STATUSES.map((value) => ({ value, label: statusLabel(value) }))].map((tab) => {
            const current = tab.value === status;
            return (
              <li key={tab.value || "all"}>
                <button
                  type="button"
                  aria-current={current ? "true" : undefined}
                  onClick={() => go({ status: tab.value })}
                  className={cn(
                    "h-9 whitespace-nowrap rounded-lg px-3.5 text-sm font-semibold transition-colors",
                    current ? "bg-primary text-white" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {tab.label}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="panel">
        {query.isPending ? (
          <ul className="divide-y divide-border" role="status" aria-busy="true">
            <li className="sr-only">Loading your projects…</li>
            {Array.from({ length: 4 }, (_, index) => (
              <li key={index} className="space-y-2 p-5">
                <Skeleton className="h-5 w-24 rounded-full" />
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
              </li>
            ))}
          </ul>
        ) : query.error ? (
          <ErrorState error={query.error} title="Your projects could not be loaded" onRetry={() => void query.refetch()} />
        ) : query.data.items.length === 0 ? (
          <EmptyState
            icon={FolderPlus}
            title={status ? `No ${statusLabel(status).toLowerCase()} projects` : "You have not posted a project yet"}
            description={status ? "Projects appear here as their status changes." : "Describe the work, set a budget range and freelancers will start competing for it."}
            action={
              status ? (
                <Button variant="outline" onClick={() => go({ status: "" })}>Show all projects</Button>
              ) : (
                <Button asChild variant="gradient"><Link href="/projects/new">Post your first project</Link></Button>
              )
            }
          />
        ) : (
          <ul className={cn("divide-y divide-border", query.isPlaceholderData && "opacity-60")}>
            {query.data.items.map((project) => <Row key={project.id} project={project} />)}
          </ul>
        )}
      </div>
      {query.data ? (
        <Pagination page={query.data.page} pageSize={query.data.page_size} total={query.data.total} onChange={(next) => go({ page: next })} />
      ) : null}
    </>
  );
}

export function MyProjects() {
  const { data: me } = useMe();
  return (
    <>
      <PageHeader
        title="My projects"
        description="Everything you have posted, from drafts to completed work."
        actions={
          me?.role === "client" ? (
            <Button asChild variant="gradient">
              <Link href="/projects/new">
                <PlusCircle aria-hidden />
                Post a project
              </Link>
            </Button>
          ) : null
        }
      />
      <OnlyRole role="client" what="manage projects">
        <List />
      </OnlyRole>
    </>
  );
}
