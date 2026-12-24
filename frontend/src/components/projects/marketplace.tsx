"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { FolderSearch, Search, SlidersHorizontal, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useState, type FormEvent } from "react";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { api, withQuery } from "@/lib/api";
import { useMe } from "@/lib/auth";
import { CATEGORIES, categoryLabel, money } from "@/lib/format";
import { useSkills } from "@/lib/queries";
import type { Category, Page, ProjectSummary } from "@/lib/types";
import { ProjectCard, ProjectCardSkeleton } from "./project-card";
import { SkillPicker } from "./skill-picker";

const PAGE_SIZE = 12;
const SORTS = [
  { value: "newest", label: "Newest first" },
  { value: "budget_high", label: "Highest budget" },
  { value: "budget_low", label: "Lowest budget" },
] as const;
type Sort = (typeof SORTS)[number]["value"];

interface Filters {
  q: string;
  category: Category | "";
  budget_min: string;
  budget_max: string;
  skills: string[];
  sort: Sort;
  page: number;
}

const amount = (value: string | null) => (value && /^\d{1,8}$/.test(value) ? value : "");

/** The URL is the single source of truth for every filter, so a search can be shared or bookmarked. */
function readFilters(params: URLSearchParams): Filters {
  const category = params.get("category");
  const sort = params.get("sort");
  const page = Number(params.get("page"));
  return {
    q: (params.get("q") ?? "").slice(0, 100),
    category: CATEGORIES.some((item) => item.value === category) ? (category as Category) : "",
    budget_min: amount(params.get("budget_min")),
    budget_max: amount(params.get("budget_max")),
    skills: (params.get("skills") ?? "").split(",").map((slug) => slug.trim()).filter((slug) => /^[a-z0-9-]{1,60}$/.test(slug)).slice(0, 12),
    sort: SORTS.some((item) => item.value === sort) ? (sort as Sort) : "newest",
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

function toSearch(filters: Filters): string {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.category) params.set("category", filters.category);
  if (filters.budget_min) params.set("budget_min", filters.budget_min);
  if (filters.budget_max) params.set("budget_max", filters.budget_max);
  if (filters.skills.length) params.set("skills", filters.skills.join(","));
  if (filters.sort !== "newest") params.set("sort", filters.sort);
  if (filters.page > 1) params.set("page", String(filters.page));
  return params.toString();
}

function FilterFields({ filters, apply }: { filters: Filters; apply: (patch: Partial<Filters>) => void }) {
  const ids = useId();
  // Typed values are held locally and applied on blur or Enter, so the list does not jump per keystroke.
  const [min, setMin] = useState(filters.budget_min);
  const [max, setMax] = useState(filters.budget_max);
  const [syncedFrom, setSyncedFrom] = useState(`${filters.budget_min}|${filters.budget_max}`);
  const incoming = `${filters.budget_min}|${filters.budget_max}`;
  if (incoming !== syncedFrom) {
    setSyncedFrom(incoming);
    setMin(filters.budget_min);
    setMax(filters.budget_max);
  }
  const rangeError = min && max && Number(min) > Number(max) ? "The minimum is higher than the maximum." : null;

  function commitBudget() {
    if (rangeError) return;
    if (min !== filters.budget_min || max !== filters.budget_max) apply({ budget_min: min, budget_max: max });
  }
  const digits = (value: string) => value.replace(/\D/g, "").slice(0, 8);

  return (
    <div className="grid gap-5">
      <div className="grid gap-1.5">
        <Label htmlFor={`${ids}-category`}>Category</Label>
        <Select value={filters.category || "all"} onValueChange={(value) => apply({ category: value === "all" ? "" : (value as Category) })}>
          <SelectTrigger id={`${ids}-category`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {CATEGORIES.map((category) => (
              <SelectItem key={category.value} value={category.value}>{category.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <fieldset className="grid gap-1.5">
        <legend className="mb-1.5 text-sm font-medium text-foreground">Budget (USD)</legend>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label htmlFor={`${ids}-min`} className="sr-only">Minimum budget</Label>
            <Input
              id={`${ids}-min`} inputMode="numeric" placeholder="Min" value={min} aria-invalid={!!rangeError}
              aria-describedby={rangeError ? `${ids}-range` : undefined}
              onChange={(event) => setMin(digits(event.target.value))} onBlur={commitBudget}
              onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commitBudget(); } }}
            />
          </div>
          <div>
            <Label htmlFor={`${ids}-max`} className="sr-only">Maximum budget</Label>
            <Input
              id={`${ids}-max`} inputMode="numeric" placeholder="Max" value={max} aria-invalid={!!rangeError}
              aria-describedby={rangeError ? `${ids}-range` : undefined}
              onChange={(event) => setMax(digits(event.target.value))} onBlur={commitBudget}
              onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commitBudget(); } }}
            />
          </div>
        </div>
        {rangeError ? <p id={`${ids}-range`} role="alert" className="text-xs font-medium text-destructive">{rangeError}</p> : null}
      </fieldset>

      <div className="grid gap-1.5">
        <p id={`${ids}-skills`} className="text-sm font-medium text-foreground">Skills</p>
        <SkillPicker compact by="slug" value={filters.skills} onChange={(skills) => apply({ skills })} max={12} labelledBy={`${ids}-skills`} />
      </div>
    </div>
  );
}

export function Marketplace() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const filters = readFilters(new URLSearchParams(searchParams.toString()));
  const { data: me } = useMe();
  const { data: skills } = useSkills();
  const [sheetOpen, setSheetOpen] = useState(false);
  const searchId = useId();
  const sortId = useId();

  const [term, setTerm] = useState(filters.q);
  const [syncedQ, setSyncedQ] = useState(filters.q);
  if (filters.q !== syncedQ) {
    setSyncedQ(filters.q);
    setTerm(filters.q);
  }

  function apply(patch: Partial<Filters>) {
    // Any filter change returns to the first page.
    const next = { ...filters, page: 1, ...patch };
    const search = toSearch(next);
    router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false });
  }

  // Search as you type, after a short pause.
  useEffect(() => {
    const trimmed = term.trim();
    if (trimmed === filters.q) return;
    const timer = setTimeout(() => apply({ q: trimmed }), 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the typed term schedules a search
  }, [term]);

  const query = useQuery({
    queryKey: ["projects", "list", toSearch(filters)],
    queryFn: ({ signal }) =>
      api.get<Page<ProjectSummary>>(
        withQuery("/projects", {
          q: filters.q,
          category: filters.category,
          budget_min: filters.budget_min,
          budget_max: filters.budget_max,
          skills: filters.skills.join(","),
          sort: filters.sort,
          page: filters.page,
          page_size: PAGE_SIZE,
        }),
        signal,
      ),
    placeholderData: keepPreviousData,
  });

  const skillName = (slug: string) => skills?.find((skill) => skill.slug === slug)?.name ?? slug;
  const chips: { key: string; label: string; clear: () => void }[] = [];
  if (filters.q) chips.push({ key: "q", label: `“${filters.q}”`, clear: () => { setTerm(""); apply({ q: "" }); } });
  if (filters.category) chips.push({ key: "category", label: categoryLabel(filters.category), clear: () => apply({ category: "" }) });
  if (filters.budget_min) chips.push({ key: "min", label: `From ${money(Number(filters.budget_min))}`, clear: () => apply({ budget_min: "" }) });
  if (filters.budget_max) chips.push({ key: "max", label: `Up to ${money(Number(filters.budget_max))}`, clear: () => apply({ budget_max: "" }) });
  for (const slug of filters.skills) {
    chips.push({ key: `skill-${slug}`, label: skillName(slug), clear: () => apply({ skills: filters.skills.filter((item) => item !== slug) }) });
  }
  const panelCount = chips.filter((chip) => chip.key !== "q").length;

  function clearAll() {
    setTerm("");
    router.replace(pathname, { scroll: false });
  }

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    apply({ q: term.trim() });
  }

  const total = query.data?.total ?? 0;

  return (
    <>
      <PageHeader
        title="Browse projects"
        description="Open projects from clients who are ready for proposals. Send yours, then settle the terms in a negotiation room."
        actions={
          me?.role === "client" ? (
            <Button asChild variant="gradient">
              <Link href="/projects/new">Post a project</Link>
            </Button>
          ) : null
        }
      />

      <div className="grid gap-6 lg:grid-cols-[17.5rem_1fr]">
        <aside aria-label="Filters" className="panel hidden h-fit p-5 lg:block">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-bold text-foreground">Filters</h2>
            {panelCount > 0 ? (
              <button type="button" onClick={clearAll} className="text-xs font-semibold text-primary underline-offset-4 hover:underline">
                Clear all
              </button>
            ) : null}
          </div>
          <FilterFields filters={filters} apply={apply} />
        </aside>

        <section aria-label="Projects" className="min-w-0">
          <div className="panel mb-4 flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
            <form role="search" onSubmit={submitSearch} className="relative flex-1">
              <Label htmlFor={searchId} className="sr-only">Search projects</Label>
              <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id={searchId} type="search" value={term} maxLength={100} placeholder="Search by title or description"
                onChange={(event) => setTerm(event.target.value)} className="pl-9"
              />
            </form>
            <div className="flex items-center gap-2">
              <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
                <SheetTrigger asChild>
                  <Button variant="outline" className="flex-1 bg-card lg:hidden">
                    <SlidersHorizontal aria-hidden />
                    Filters
                    {panelCount > 0 ? <span className="tabular grid size-5 place-items-center rounded-full bg-primary text-[0.6875rem] text-white">{panelCount}</span> : null}
                  </Button>
                </SheetTrigger>
                <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-sm">
                  <SheetHeader className="border-b border-border px-5 py-4">
                    <SheetTitle>Filters</SheetTitle>
                    <SheetDescription>Results update as you change them.</SheetDescription>
                  </SheetHeader>
                  <div className="flex-1 overflow-y-auto p-5">
                    <FilterFields filters={filters} apply={apply} />
                  </div>
                  <div className="flex gap-2 border-t border-border p-4">
                    <Button variant="outline" className="flex-1" onClick={clearAll} disabled={chips.length === 0}>Clear all</Button>
                    <Button variant="gradient" className="flex-1" onClick={() => setSheetOpen(false)}>
                      Show {query.isPending ? "" : total} {total === 1 ? "project" : "projects"}
                    </Button>
                  </div>
                </SheetContent>
              </Sheet>
              <Label htmlFor={sortId} className="sr-only">Sort projects</Label>
              <Select value={filters.sort} onValueChange={(value) => apply({ sort: value as Sort })}>
                <SelectTrigger id={sortId} className="flex-1 sm:w-44 sm:flex-none">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
                  {SORTS.map((sort) => (
                    <SelectItem key={sort.value} value={sort.value}>{sort.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="mb-4 flex min-h-7 flex-wrap items-center gap-2">
            <p className="tabular mr-1 text-sm text-muted-foreground" aria-live="polite">
              {query.isPending ? "Loading projects…" : query.error ? "" : `${total} ${total === 1 ? "project" : "projects"}`}
            </p>
            {chips.map((chip) => (
              <button
                key={chip.key} type="button" onClick={chip.clear}
                className="inline-flex h-7 items-center gap-1 rounded-full bg-card pl-3 pr-2 text-xs font-semibold text-foreground ring-1 ring-border hover:ring-primary"
              >
                {chip.label}
                <X aria-hidden className="size-3.5 text-muted-foreground" />
                <span className="sr-only">Remove filter</span>
              </button>
            ))}
          </div>

          {query.isPending ? (
            <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3" role="status" aria-busy="true">
              <span className="sr-only">Loading projects…</span>
              {Array.from({ length: 6 }, (_, index) => <ProjectCardSkeleton key={index} />)}
            </div>
          ) : query.error ? (
            <div className="panel">
              <ErrorState error={query.error} title="Projects could not be loaded" onRetry={() => void query.refetch()} />
            </div>
          ) : query.data.items.length === 0 ? (
            <div className="panel">
              <EmptyState
                icon={FolderSearch}
                title={chips.length > 0 ? "No project matches these filters" : "No open projects right now"}
                description={chips.length > 0 ? "Try a wider budget, fewer skills or a different search." : "New projects appear here as soon as a client publishes them."}
                action={chips.length > 0 ? <Button variant="outline" onClick={clearAll}>Clear all filters</Button> : null}
              />
            </div>
          ) : (
            <>
              <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3" aria-busy={query.isPlaceholderData}>
                {query.data.items.map((project) => (
                  <li key={project.id} className={query.isPlaceholderData ? "opacity-60 transition-opacity" : undefined}>
                    <ProjectCard project={project} />
                  </li>
                ))}
              </ul>
              <Pagination
                page={query.data.page} pageSize={query.data.page_size} total={query.data.total}
                onChange={(page) => {
                  const search = toSearch({ ...filters, page });
                  router.push(search ? `${pathname}?${search}` : pathname);
                }}
              />
            </>
          )}
        </section>
      </div>
    </>
  );
}
