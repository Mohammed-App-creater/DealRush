"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, BadgeCheck, CalendarDays, ExternalLink, MapPin, Pencil, UserRoundX, Wallet } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { SkillChips } from "@/components/app/skill-chips";
import { UserAvatar } from "@/components/app/user-avatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, isApiError } from "@/lib/api";
import { useMe } from "@/lib/auth";
import { date, money } from "@/lib/format";
import type { FreelancerProfile as Profile } from "@/lib/types";

/** Only http(s) links are rendered as links. The API validates too; this is the second lock. */
function safeHttpUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function FreelancerProfile({ id }: { id: string }) {
  const { data: me } = useMe();
  const { data: profile, isPending, error, refetch } = useQuery({
    queryKey: ["freelancers", "detail", id],
    queryFn: () => api.get<Profile>(`/freelancers/${id}`),
  });

  const back = (
    <Link href="/freelancers" className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-primary">
      <ArrowLeft aria-hidden className="size-4" />
      All freelancers
    </Link>
  );

  if (isPending) {
    return (
      <div role="status" aria-busy="true">
        <span className="sr-only">Loading profile…</span>
        <Skeleton className="mb-6 h-5 w-32" />
        <div className="panel space-y-5 p-6 sm:p-8">
          <div className="flex items-center gap-4">
            <Skeleton className="size-20 rounded-full" />
            <div className="flex-1 space-y-2"><Skeleton className="h-7 w-1/2" /><Skeleton className="h-4 w-3/4" /></div>
          </div>
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-8 w-2/3" />
        </div>
      </div>
    );
  }
  if (error) {
    const missing = isApiError(error) && (error.status === 404 || error.status === 422);
    return (
      <>
        {back}
        <div className="panel">
          {missing ? (
            <EmptyState
              icon={UserRoundX}
              title="This freelancer profile does not exist"
              description="The link may be old, or the account is no longer active."
              action={
                <Button asChild variant="outline">
                  <Link href="/freelancers">Browse freelancers</Link>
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

  const portfolio = safeHttpUrl(profile.portfolio_url);
  const mine = me?.id === profile.user.id;

  return (
    <>
      {back}
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_20rem]">
        <article className="panel min-w-0 p-6 sm:p-8">
          <div className="flex flex-wrap items-center gap-4">
            <UserAvatar user={profile.user} size="xl" />
            <div className="min-w-0 flex-1">
              <h1 className="break-words text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">{profile.user.display_name}</h1>
              <p className="mt-1 text-base text-muted-foreground">{profile.headline || "Freelancer"}</p>
            </div>
            {mine ? (
              <Button asChild variant="outline" className="bg-card">
                <Link href="/profile"><Pencil aria-hidden />Edit profile</Link>
              </Button>
            ) : null}
          </div>

          <h2 className="mt-8 text-sm font-bold uppercase tracking-wide text-muted-foreground">About</h2>
          {profile.bio ? (
            <p className="mt-3 whitespace-pre-wrap break-words text-[0.9375rem] leading-7 text-foreground">{profile.bio}</p>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">{mine ? "You have not written a bio yet." : "This freelancer has not written a bio yet."}</p>
          )}

          <h2 className="mt-8 text-sm font-bold uppercase tracking-wide text-muted-foreground">Skills</h2>
          {profile.skills.length > 0 ? (
            <SkillChips skills={profile.skills} className="mt-3" />
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">No skills listed yet.</p>
          )}
        </article>

        <aside className="panel p-5">
          <dl className="grid gap-4">
            <div className="flex items-start gap-3">
              <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><Wallet className="size-5" /></span>
              <div>
                <dt className="text-xs text-muted-foreground">Hourly rate</dt>
                <dd className="tabular text-lg font-extrabold text-primary">{profile.hourly_rate !== null ? money(profile.hourly_rate) : "Not set"}</dd>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><BadgeCheck className="size-5" /></span>
              <div>
                <dt className="text-xs text-muted-foreground">Completed contracts</dt>
                <dd className="tabular text-sm font-bold text-foreground">{profile.completed_contracts}</dd>
              </div>
            </div>
            {profile.location ? (
              <div className="flex items-start gap-3">
                <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><MapPin className="size-5" /></span>
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">Location</dt>
                  <dd className="break-words text-sm font-bold text-foreground">{profile.location}</dd>
                </div>
              </div>
            ) : null}
            <div className="flex items-start gap-3">
              <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><CalendarDays className="size-5" /></span>
              <div>
                <dt className="text-xs text-muted-foreground">Member since</dt>
                <dd className="text-sm font-bold text-foreground">{date(profile.member_since)}</dd>
              </div>
            </div>
          </dl>
          {portfolio ? (
            <Button asChild variant="outline" className="mt-5 w-full bg-card">
              <a href={portfolio} target="_blank" rel="noopener noreferrer nofollow">
                <ExternalLink aria-hidden />
                Portfolio<span className="sr-only"> (opens in a new tab)</span>
              </a>
            </Button>
          ) : null}
          {me?.role === "client" ? (
            <p className="mt-5 border-t border-border pt-4 text-xs leading-relaxed text-muted-foreground">
              Freelancers join a negotiation through a proposal. Publish a project and invite the proposals you like.
            </p>
          ) : null}
        </aside>
      </div>
    </>
  );
}
