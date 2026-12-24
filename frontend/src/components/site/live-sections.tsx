"use client";

import { ArrowRight, BrainCircuit, CloudCog, Code2, FolderSearch, PenLine, Palette, Smartphone, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { ProjectCard, ProjectCardSkeleton } from "@/components/projects/project-card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CATEGORIES, moneyCompact, number } from "@/lib/format";
import { useFeaturedProjects, usePlatformStats } from "@/lib/queries";
import type { Category } from "@/lib/types";

const CATEGORY_ICONS: Record<Category, LucideIcon> = {
  web_development: Code2,
  mobile_apps: Smartphone,
  ui_ux_design: Palette,
  data_ai: BrainCircuit,
  devops_cloud: CloudCog,
  writing_marketing: PenLine,
};

/** Live platform numbers. Rendered only when the API answers: no placeholder figures. */
export function StatsStrip() {
  const { data, isPending, isError } = usePlatformStats();
  if (isError) return null;
  const items = [
    { label: "Open projects", value: data ? number(data.open_projects) : null },
    { label: "Freelancers", value: data ? number(data.freelancers) : null },
    { label: "Contracts completed", value: data ? number(data.contracts_completed) : null },
    { label: "Agreed in negotiations", value: data ? moneyCompact(data.value_negotiated) : null },
  ];
  return (
    <section aria-label="DealRush right now" className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
      <dl className="panel grid grid-cols-2 divide-border max-lg:[&>*:nth-child(-n+2)]:border-b max-lg:[&>*:nth-child(odd)]:border-r lg:grid-cols-4 lg:divide-x">
        {items.map((item) => (
          <div key={item.label} className="flex flex-col-reverse gap-1 px-5 py-5 text-center">
            <dt className="text-xs font-medium text-muted-foreground sm:text-sm">{item.label}</dt>
            <dd className="tabular text-2xl font-extrabold tracking-tight text-primary sm:text-3xl">
              {isPending ? <Skeleton className="mx-auto h-8 w-20" /> : item.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function CategoryGrid() {
  const { data, isPending } = usePlatformStats();
  const counts = new Map(data?.categories.map((entry) => [entry.category, entry.open_projects]));
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {CATEGORIES.map((category) => {
        const Icon = CATEGORY_ICONS[category.value];
        const count = counts.get(category.value);
        return (
          <li key={category.value}>
            <Link
              href={`/projects?category=${category.value}`}
              className="panel group flex items-center gap-4 p-4 transition-shadow hover:shadow-lift"
            >
              <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-xl bg-secondary text-primary">
                <Icon className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-foreground group-hover:text-primary">{category.label}</span>
                <span className="tabular block text-xs text-muted-foreground">
                  {isPending ? (
                    <Skeleton className="mt-1 h-3 w-24" />
                  ) : count === undefined ? (
                    "Browse open projects"
                  ) : (
                    `${number(count)} open ${count === 1 ? "project" : "projects"}`
                  )}
                </span>
              </span>
              <ArrowRight aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function FeaturedProjects() {
  const { data, isPending, error, refetch } = useFeaturedProjects();
  if (isPending) {
    return (
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" role="status" aria-busy="true">
        <span className="sr-only">Loading projects…</span>
        {Array.from({ length: 3 }, (_, index) => (
          <ProjectCardSkeleton key={index} />
        ))}
      </div>
    );
  }
  if (error) {
    return (
      <div className="panel">
        <ErrorState error={error} title="Projects could not be loaded" onRetry={() => void refetch()} />
      </div>
    );
  }
  if (data.length === 0) {
    return (
      <div className="panel">
        <EmptyState
          icon={FolderSearch}
          title="No open projects yet"
          description="Be the first to publish one. Freelancers are notified as soon as it is open."
          action={
            <Button asChild variant="gradient">
              <Link href="/register">Post a project</Link>
            </Button>
          }
        />
      </div>
    );
  }
  return (
    <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {data.map((project) => (
        <li key={project.id}>
          <ProjectCard project={project} />
        </li>
      ))}
    </ul>
  );
}
