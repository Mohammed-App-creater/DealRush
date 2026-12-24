"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { BadgeCheck, MapPin, Search, UserSearch } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useState, type FormEvent } from "react";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { SkillChips } from "@/components/app/skill-chips";
import { UserAvatar } from "@/components/app/user-avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { api, withQuery } from "@/lib/api";
import { money } from "@/lib/format";
import { useSkills } from "@/lib/queries";
import type { FreelancerProfile, Page } from "@/lib/types";

const PAGE_SIZE = 12;

function FreelancerCard({ profile }: { profile: FreelancerProfile }) {
  return (
    <article className="panel group relative flex h-full flex-col gap-4 p-5 transition-shadow hover:shadow-lift focus-within:shadow-lift">
      <div className="flex items-center gap-3">
        <UserAvatar user={profile.user} size="lg" />
        <div className="min-w-0">
          <h2 className="truncate text-base font-bold text-foreground">
            <Link href={`/freelancers/${profile.user.id}`} className="rounded outline-none after:absolute after:inset-0 after:rounded-[inherit] group-hover:text-primary">
              {profile.user.display_name}
            </Link>
          </h2>
          <p className="line-clamp-2 text-sm text-muted-foreground">{profile.headline || "Freelancer"}</p>
        </div>
      </div>
      <SkillChips skills={profile.skills} max={5} />
      <dl className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-4 text-xs text-muted-foreground">
        {profile.hourly_rate !== null ? (
          <div className="flex gap-1">
            <dt className="sr-only">Hourly rate</dt>
            <dd><span className="tabular text-sm font-bold text-primary">{money(profile.hourly_rate)}</span> / hour</dd>
          </div>
        ) : null}
        <div className="flex items-center gap-1">
          <BadgeCheck aria-hidden className="size-3.5" />
          <dt className="sr-only">Completed contracts</dt>
          <dd className="tabular">{profile.completed_contracts} completed</dd>
        </div>
        {profile.location ? (
          <div className="flex min-w-0 items-center gap-1">
            <MapPin aria-hidden className="size-3.5 shrink-0" />
            <dt className="sr-only">Location</dt>
            <dd className="truncate">{profile.location}</dd>
          </div>
        ) : null}
      </dl>
    </article>
  );
}

export function FreelancerDirectory() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { data: skills } = useSkills();
  const searchId = useId();
  const skillId = useId();

  const q = (params.get("q") ?? "").slice(0, 100);
  const rawSkill = params.get("skill") ?? "";
  const skill = /^[a-z0-9-]{1,60}$/.test(rawSkill) ? rawSkill : "";
  const rawPage = Number(params.get("page"));
  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;

  const [term, setTerm] = useState(q);
  const [syncedQ, setSyncedQ] = useState(q);
  if (q !== syncedQ) {
    setSyncedQ(q);
    setTerm(q);
  }

  function go(next: { q?: string; skill?: string; page?: number }, push = false) {
    const search = new URLSearchParams();
    const nextQ = next.q ?? q;
    const nextSkill = next.skill ?? skill;
    const nextPage = next.page ?? 1;
    if (nextQ) search.set("q", nextQ);
    if (nextSkill) search.set("skill", nextSkill);
    if (nextPage > 1) search.set("page", String(nextPage));
    const qs = search.toString();
    const url = qs ? `${pathname}?${qs}` : pathname;
    if (push) router.push(url);
    else router.replace(url, { scroll: false });
  }

  useEffect(() => {
    const trimmed = term.trim();
    if (trimmed === q) return;
    const timer = setTimeout(() => go({ q: trimmed }), 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the typed term schedules a search
  }, [term]);

  const query = useQuery({
    queryKey: ["freelancers", "list", q, skill, page],
    queryFn: ({ signal }) => api.get<Page<FreelancerProfile>>(withQuery("/freelancers", { q, skill, page, page_size: PAGE_SIZE }), signal),
    placeholderData: keepPreviousData,
  });
  const filtered = !!q || !!skill;
  const total = query.data?.total ?? 0;

  return (
    <>
      <PageHeader title="Find freelancers" description="People who take projects on DealRush. Open a profile to see their skills and track record." />

      <div className="panel mb-4 flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
        <form role="search" className="relative flex-1" onSubmit={(event: FormEvent) => { event.preventDefault(); go({ q: term.trim() }); }}>
          <Label htmlFor={searchId} className="sr-only">Search freelancers</Label>
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input id={searchId} type="search" value={term} maxLength={100} placeholder="Search by name or headline" onChange={(event) => setTerm(event.target.value)} className="pl-9" />
        </form>
        <Label htmlFor={skillId} className="sr-only">Filter by skill</Label>
        <Select value={skill || "all"} onValueChange={(value) => go({ skill: value === "all" ? "" : value })}>
          <SelectTrigger id={skillId} className="w-full sm:w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectItem value="all">Any skill</SelectItem>
            {skills?.map((item) => <SelectItem key={item.id} value={item.slug}>{item.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <p className="tabular mb-4 min-h-5 text-sm text-muted-foreground" aria-live="polite">
        {query.isPending ? "Loading freelancers…" : query.error ? "" : `${total} ${total === 1 ? "freelancer" : "freelancers"}`}
      </p>

      {query.isPending ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" role="status" aria-busy="true">
          <span className="sr-only">Loading freelancers…</span>
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="panel space-y-4 p-5">
              <div className="flex items-center gap-3">
                <Skeleton className="size-14 rounded-full" />
                <div className="flex-1 space-y-2"><Skeleton className="h-5 w-2/3" /><Skeleton className="h-4 w-full" /></div>
              </div>
              <Skeleton className="h-6 w-3/4 rounded-full" />
              <Skeleton className="h-8 w-full" />
            </div>
          ))}
        </div>
      ) : query.error ? (
        <div className="panel"><ErrorState error={query.error} title="Freelancers could not be loaded" onRetry={() => void query.refetch()} /></div>
      ) : query.data.items.length === 0 ? (
        <div className="panel">
          <EmptyState
            icon={UserSearch}
            title={filtered ? "No freelancer matches this search" : "No freelancers yet"}
            description={filtered ? "Try another skill or a shorter search." : "Profiles appear here as freelancers join."}
            action={filtered ? <Button variant="outline" onClick={() => { setTerm(""); router.replace(pathname, { scroll: false }); }}>Clear search</Button> : null}
          />
        </div>
      ) : (
        <>
          <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-busy={query.isPlaceholderData}>
            {query.data.items.map((profile) => (
              <li key={profile.user.id} className={query.isPlaceholderData ? "opacity-60" : undefined}><FreelancerCard profile={profile} /></li>
            ))}
          </ul>
          <Pagination page={query.data.page} pageSize={query.data.page_size} total={query.data.total} onChange={(next) => go({ page: next }, true)} />
        </>
      )}
    </>
  );
}
