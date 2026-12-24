import { CalendarDays, FileText } from "lucide-react";
import Link from "next/link";
import { SkillChips } from "@/components/app/skill-chips";
import { StatusBadge } from "@/components/app/status-badge";
import { UserAvatar } from "@/components/app/user-avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { budgetRange, categoryLabel, date, relativeTime } from "@/lib/format";
import type { ProjectSummary } from "@/lib/types";
import { cn } from "@/lib/utils";

export function ProjectCard({ project, showStatus = false, className }: { project: ProjectSummary; showStatus?: boolean; className?: string }) {
  return (
    <article className={cn("panel group relative flex h-full flex-col gap-4 p-5 transition-shadow hover:shadow-lift focus-within:shadow-lift", className)}>
      <div className="flex items-start justify-between gap-3">
        <span className="rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold text-secondary-foreground">
          {categoryLabel(project.category)}
        </span>
        {showStatus ? (
          <StatusBadge status={project.status} />
        ) : (
          <span className="shrink-0 text-xs text-muted-foreground">{relativeTime(project.created_at)}</span>
        )}
      </div>
      <div className="min-w-0">
        <h3 className="text-base font-bold leading-snug text-foreground">
          <Link href={`/projects/${project.id}`} className="rounded outline-none after:absolute after:inset-0 after:rounded-[inherit] group-hover:text-primary">
            {project.title}
          </Link>
        </h3>
        <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-muted-foreground">{project.summary}</p>
      </div>
      <SkillChips skills={project.skills} max={4} />
      <dl className="mt-auto grid grid-cols-2 gap-3 border-t border-border pt-4 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">Budget</dt>
          <dd className="tabular font-bold text-primary">{budgetRange(project.budget_min, project.budget_max)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Deadline</dt>
          <dd className="flex items-center gap-1.5 font-semibold text-foreground">
            <CalendarDays aria-hidden className="size-3.5 text-muted-foreground" />
            {date(project.deadline)}
          </dd>
        </div>
      </dl>
      <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <span className="flex min-w-0 items-center gap-2">
          <UserAvatar user={project.client} size="xs" />
          <span className="truncate">{project.client.display_name}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          <FileText aria-hidden className="size-3.5" />
          {project.proposal_count} {project.proposal_count === 1 ? "proposal" : "proposals"}
        </span>
      </div>
    </article>
  );
}

export function ProjectCardSkeleton() {
  return (
    <div className="panel flex flex-col gap-4 p-5">
      <Skeleton className="h-6 w-28 rounded-full" />
      <div className="space-y-2">
        <Skeleton className="h-5 w-4/5" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </div>
      <div className="flex gap-1.5">
        <Skeleton className="h-6 w-16 rounded-full" />
        <Skeleton className="h-6 w-20 rounded-full" />
        <Skeleton className="h-6 w-14 rounded-full" />
      </div>
      <Skeleton className="h-12 w-full" />
    </div>
  );
}
