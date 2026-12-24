"use client";

import { ArrowLeft, FileLock2 } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { isApiError } from "@/lib/api";
import { statusLabel } from "@/lib/format";
import { useProject } from "@/lib/queries";
import { ProjectForm } from "./project-form";

export function EditProject({ id }: { id: string }) {
  const { data: project, isPending, error, refetch } = useProject(id);
  const back = (
    <Link href={`/projects/${id}`} className="inline-flex items-center gap-1.5 font-medium hover:text-primary">
      <ArrowLeft aria-hidden className="size-4" />
      Back to the project
    </Link>
  );

  let body;
  if (isPending) {
    body = (
      <div className="grid gap-6" role="status" aria-busy="true">
        <span className="sr-only">Loading project…</span>
        <Skeleton className="h-96 w-full rounded-2xl" />
        <Skeleton className="h-56 w-full rounded-2xl" />
      </div>
    );
  } else if (error) {
    const missing = isApiError(error) && (error.status === 404 || error.status === 422);
    body = (
      <div className="panel">
        <ErrorState error={error} title={missing ? "This project is not available" : undefined} onRetry={missing ? undefined : () => void refetch()} />
      </div>
    );
  } else if (!project.is_owner) {
    body = (
      <div className="panel">
        <EmptyState icon={FileLock2} title="Only the owner can edit this project" description="You can still read it in the marketplace." action={<Button asChild variant="outline"><Link href={`/projects/${id}`}>View project</Link></Button>} />
      </div>
    );
  } else if (project.status !== "draft" && project.status !== "open") {
    body = (
      <div className="panel">
        <EmptyState
          icon={FileLock2}
          title="This project can no longer be edited"
          description={`Its status is “${statusLabel(project.status)}”. Only drafts and open projects can change.`}
          action={<Button asChild variant="outline"><Link href={`/projects/${id}`}>View project</Link></Button>}
        />
      </div>
    );
  } else {
    // Keyed so the form restarts from fresh server values if the proposal count changes.
    body = <ProjectForm key={`${project.id}-${project.proposal_count}`} project={project} />;
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow={back} title="Edit project" description={project ? project.title : undefined} />
      {body}
    </div>
  );
}
