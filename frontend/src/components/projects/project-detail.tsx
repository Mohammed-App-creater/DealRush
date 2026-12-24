"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Ban, CalendarDays, CheckCircle2, FileSignature, FileText, FileX2, Loader2, LogIn, Pencil, Rocket, Wallet } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { SkillChips } from "@/components/app/skill-chips";
import { StatusBadge } from "@/components/app/status-badge";
import { UserAvatar } from "@/components/app/user-avatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage, isApiError } from "@/lib/api";
import { useMe } from "@/lib/auth";
import { budgetRange, categoryLabel, date, relativeTime } from "@/lib/format";
import { projectKey, useProject } from "@/lib/queries";
import type { ProjectDetail as Project } from "@/lib/types";
import { ProposalForm } from "./proposal-form";
import { ReportDialog } from "./report-dialog";

function BackLink() {
  return (
    <Link href="/projects" className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-primary">
      <ArrowLeft aria-hidden className="size-4" />
      All projects
    </Link>
  );
}

function OwnerActions({ project }: { project: Project }) {
  const queryClient = useQueryClient();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const editable = project.status === "draft" || project.status === "open";

  function done(updated: Project, message: string) {
    queryClient.setQueryData(projectKey(project.id), updated);
    void queryClient.invalidateQueries({ queryKey: ["projects"], refetchType: "inactive" });
    void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    toast.success(message);
  }

  const publish = useMutation({
    mutationFn: () => api.post<Project>(`/projects/${project.id}/publish`),
    onSuccess: (updated) => done(updated, "Project published. Freelancers can now send proposals."),
    onError: (error) => toast.error(errorMessage(error, "The project could not be published.")),
  });
  const cancel = useMutation({
    mutationFn: () => api.post<Project>(`/projects/${project.id}/cancel`),
    onSuccess: (updated) => done(updated, "Project cancelled."),
    onError: (error) => toast.error(errorMessage(error, "The project could not be cancelled.")),
  });

  return (
    <div className="panel p-5">
      <h2 className="text-sm font-bold text-foreground">Your project</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {project.status === "draft"
          ? "This draft is visible only to you. Publish it to start receiving proposals."
          : project.status === "open"
            ? project.proposal_count > 0
              ? "Proposals are in. Compare them and invite a freelancer to negotiate."
              : "Open and waiting for the first proposal."
            : project.status === "in_progress"
              ? "A contract is running for this project."
              : `This project is ${project.status.replace("_", " ")}.`}
      </p>
      <div className="mt-4 flex flex-col gap-2">
        {project.status === "draft" ? (
          <Button variant="gradient" onClick={() => publish.mutate()} disabled={publish.isPending}>
            {publish.isPending ? <Loader2 aria-hidden className="animate-spin" /> : <Rocket aria-hidden />}
            {publish.isPending ? "Publishing…" : "Publish project"}
          </Button>
        ) : null}
        {project.status !== "draft" ? (
          <Button asChild variant={project.status === "open" ? "gradient" : "outline"}>
            <Link href={`/projects/${project.id}/proposals`}>
              <FileText aria-hidden />
              Review proposals ({project.proposal_count})
            </Link>
          </Button>
        ) : null}
        {project.contract_id ? (
          <Button asChild variant="outline">
            <Link href={`/contracts/${project.contract_id}`}>
              <FileSignature aria-hidden />
              Open contract
            </Link>
          </Button>
        ) : null}
        {editable ? (
          <>
            <Button asChild variant="outline">
              <Link href={`/projects/${project.id}/edit`}>
                <Pencil aria-hidden />
                Edit project
              </Link>
            </Button>
            <Button variant="destructive" onClick={() => setConfirmCancel(true)}>
              <Ban aria-hidden />
              Cancel project
            </Button>
          </>
        ) : null}
      </div>
      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title="Cancel this project?"
        description={
          project.proposal_count > 0
            ? "The project leaves the marketplace and every proposal on it is rejected. This cannot be undone."
            : "The project leaves the marketplace. This cannot be undone."
        }
        confirmLabel="Cancel project"
        cancelLabel="Keep project"
        destructive
        onConfirm={() => cancel.mutateAsync()}
      />
    </div>
  );
}

function ProposalPanel({ project }: { project: Project }) {
  const { data: me, isPending } = useMe();
  const here = `/projects/${project.id}`;

  if (isPending) return <Skeleton className="h-40 w-full rounded-2xl" />;

  if (project.contract_id && !project.is_owner) {
    return (
      <div className="panel p-5">
        <h2 className="text-sm font-bold text-foreground">You won this project</h2>
        <p className="mt-1 text-sm text-muted-foreground">Both sides accepted the final offer and a contract is in place.</p>
        <Button asChild variant="gradient" className="mt-4 w-full">
          <Link href={`/contracts/${project.contract_id}`}>
            <FileSignature aria-hidden />
            Open contract
          </Link>
        </Button>
      </div>
    );
  }

  if (project.my_proposal_id) {
    return (
      <div className="panel p-5">
        <p className="flex items-center gap-2 text-sm font-bold text-foreground">
          <CheckCircle2 aria-hidden className="size-5 text-success" />
          Your proposal is in
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          You can edit or withdraw it while the client has not responded. If they invite you, a negotiation room opens.
        </p>
        <Button asChild variant="outline" className="mt-4 w-full">
          <Link href="/proposals">View my proposals</Link>
        </Button>
      </div>
    );
  }

  if (project.status !== "open") {
    return (
      <div className="panel p-5">
        <h2 className="text-sm font-bold text-foreground">Not accepting proposals</h2>
        <p className="mt-1 text-sm text-muted-foreground">This project is no longer open.</p>
      </div>
    );
  }

  if (!me) {
    return (
      <div className="relative overflow-hidden rounded-2xl bg-brand p-6 text-white shadow-brand">
        <span aria-hidden className="pointer-events-none absolute -right-10 -top-12 size-40 rounded-full bg-white/10" />
        <h2 className="text-lg font-extrabold">Want this project?</h2>
        <p className="mt-1 text-sm leading-relaxed text-white/95">Sign in as a freelancer to send your price and delivery time.</p>
        <div className="mt-4 flex flex-col gap-2">
          <Button asChild className="bg-white text-primary hover:bg-white/90">
            <Link href={`/login?next=${encodeURIComponent(here)}`}>
              <LogIn aria-hidden />
              Log in to send a proposal
            </Link>
          </Button>
          <Button asChild variant="outline" className="border-white/40 bg-white/10 text-white hover:bg-white/20 hover:text-white">
            <Link href={`/register?next=${encodeURIComponent(here)}`}>Create an account</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (me.role === "freelancer") {
    return (
      <div className="panel p-5">
        <h2 className="text-base font-bold text-foreground">Send a proposal</h2>
        <p className="mb-4 mt-1 text-sm text-muted-foreground">One proposal per project. The numbers are your opening offer.</p>
        <ProposalForm project={project} />
      </div>
    );
  }

  return (
    <div className="panel p-5">
      <h2 className="text-sm font-bold text-foreground">Proposals come from freelancers</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {me.role === "client"
          ? "You are signed in as a client, so you can publish projects but not bid on them."
          : me.role === "admin"
            ? "Administrators can review this project from the admin area."
            : "Finish setting up your account to take part."}
      </p>
      {me.role === null ? (
        <Button asChild variant="gradient" className="mt-4 w-full">
          <Link href="/onboarding">Finish setup</Link>
        </Button>
      ) : null}
    </div>
  );
}

export function ProjectDetail({ id }: { id: string }) {
  const { data: project, isPending, error, refetch } = useProject(id);
  const { data: me } = useMe();

  if (isPending) {
    return (
      <div role="status" aria-busy="true">
        <span className="sr-only">Loading project…</span>
        <Skeleton className="mb-6 h-5 w-28" />
        <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
          <div className="panel space-y-4 p-6">
            <Skeleton className="h-6 w-32 rounded-full" />
            <Skeleton className="h-9 w-3/4" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-40 w-full" />
          </div>
          <div className="space-y-4">
            <Skeleton className="h-44 w-full rounded-2xl" />
            <Skeleton className="h-56 w-full rounded-2xl" />
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    const missing = isApiError(error) && (error.status === 404 || error.status === 422);
    return (
      <>
        <div className="mb-6"><BackLink /></div>
        <div className="panel">
          {missing ? (
            <EmptyState
              icon={FileX2}
              title="This project is not available"
              description="It may have been closed, removed, or it is a draft that only its owner can see."
              action={
                <Button asChild variant="outline">
                  <Link href="/projects">Browse open projects</Link>
                </Button>
              }
            />
          ) : (
            <ErrorState error={error} onRetry={() => void refetch()} />
          )}
        </div>
      </>
    );
  }

  return (
    <>
      <div className="mb-6"><BackLink /></div>
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_22rem]">
        <article className="panel min-w-0 p-6 sm:p-8">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold text-secondary-foreground">{categoryLabel(project.category)}</span>
            <StatusBadge status={project.status} />
            <span className="text-xs text-muted-foreground">Posted {relativeTime(project.created_at)}</span>
          </div>
          <h1 className="mt-4 break-words text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">{project.title}</h1>
          <p className="mt-3 text-base leading-relaxed text-muted-foreground">{project.summary}</p>

          <h2 className="mt-8 text-sm font-bold uppercase tracking-wide text-muted-foreground">About the project</h2>
          {/* Plain text from the API, rendered as text. */}
          <p className="mt-3 whitespace-pre-wrap break-words text-[0.9375rem] leading-7 text-foreground">{project.description}</p>

          {project.skills.length > 0 ? (
            <>
              <h2 className="mt-8 text-sm font-bold uppercase tracking-wide text-muted-foreground">Skills needed</h2>
              <SkillChips skills={project.skills} className="mt-3" />
            </>
          ) : null}

          {me && !project.is_owner && me.role !== "admin" ? (
            <div className="mt-8 border-t border-border pt-4">
              <ReportDialog projectId={project.id} />
            </div>
          ) : null}
        </article>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-24">
          <div className="panel p-5">
            <dl className="grid gap-4">
              <div className="flex items-start gap-3">
                <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><Wallet className="size-5" /></span>
                <div>
                  <dt className="text-xs text-muted-foreground">Budget</dt>
                  <dd className="tabular text-lg font-extrabold text-primary">{budgetRange(project.budget_min, project.budget_max)}</dd>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><CalendarDays className="size-5" /></span>
                <div>
                  <dt className="text-xs text-muted-foreground">Deadline</dt>
                  <dd className="text-sm font-bold text-foreground">{date(project.deadline)} <span className="font-normal text-muted-foreground">({relativeTime(project.deadline)})</span></dd>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><FileText className="size-5" /></span>
                <div>
                  <dt className="text-xs text-muted-foreground">Competition</dt>
                  <dd className="text-sm font-bold text-foreground">{project.proposal_count} {project.proposal_count === 1 ? "proposal" : "proposals"} so far</dd>
                </div>
              </div>
            </dl>
            <div className="mt-5 flex items-center gap-3 border-t border-border pt-4">
              <UserAvatar user={project.client} size="md" />
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Client</p>
                <p className="truncate text-sm font-semibold text-foreground">{project.client.display_name}</p>
              </div>
            </div>
          </div>

          {project.is_owner ? <OwnerActions project={project} /> : <ProposalPanel project={project} />}
        </aside>
      </div>
    </>
  );
}
