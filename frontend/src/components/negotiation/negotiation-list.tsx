"use client";

import { useState } from "react";
import Link from "next/link";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronRight, Hourglass, Lock, MessagesSquare } from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { StatusBadge } from "@/components/app/status-badge";
import { UserAvatar } from "@/components/app/user-avatar";
import { FilterTabs, RowsSkeleton } from "@/components/dashboard/shared";
import { negotiationKeys } from "@/hooks/use-negotiation-room";
import { api, withQuery } from "@/lib/api";
import { useMe } from "@/lib/auth";
import { money, relativeTime } from "@/lib/format";
import type { NegotiationStatus, NegotiationSummary, Page } from "@/lib/types";
import { days } from "./deal-logic";

type Filter = "all" | NegotiationStatus;
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "agreed", label: "Agreed" },
  { value: "expired", label: "Expired" },
  { value: "rejected", label: "Rejected" },
  { value: "cancelled", label: "Cancelled" },
];
const PAGE_SIZE = 12;

function Row({ item, myId }: { item: NegotiationSummary; myId: string | undefined }) {
  const isClient = item.client.id === myId;
  const isFreelancer = item.freelancer.id === myId;
  const them = isClient ? item.freelancer : item.client;
  const observer = !isClient && !isFreelancer;
  const offer = item.latest_offer;
  const last = item.last_message;
  const lastAt = [last?.created_at, offer?.created_at, item.created_at].filter((v): v is string => Boolean(v)).sort().pop()!;
  const yourMove = item.status === "active" && offer?.status === "pending" && offer.sender_id !== myId && !observer;

  return (
    <li>
      <Link
        href={`/negotiations/${item.id}`}
        className="panel group flex items-start gap-3 p-4 outline-none transition-[box-shadow,border-color] hover:border-indigo-300 hover:shadow-lift motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-indigo-500 motion-reduce:transition-none sm:items-center sm:gap-4"
      >
        <UserAvatar user={them} size="md" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold text-foreground">{observer ? `${item.client.display_name} and ${item.freelancer.display_name}` : them.display_name}</span>
            <StatusBadge status={item.status} />
            {yourMove ? <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-xs font-semibold text-white">Your move</span> : null}
          </div>
          <p className="truncate text-sm text-muted-foreground">{item.project.title}</p>
          <p className="mt-1 line-clamp-1 text-sm text-foreground/80">
            {last ? (
              <>
                <span className="text-muted-foreground">{last.sender.id === myId ? "You: " : `${last.sender.display_name}: `}</span>
                {last.body}
              </>
            ) : (
              <span className="text-muted-foreground">No messages yet</span>
            )}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground sm:hidden">
            {offer ? (
              <span className="inline-flex items-center gap-1 font-medium tabular-nums text-foreground">
                {offer.is_final ? <Lock className="size-3" aria-hidden="true" /> : null}
                {money(offer.amount)} · {days(offer.delivery_days)}
              </span>
            ) : null}
            <span>{relativeTime(lastAt)}</span>
          </div>
        </div>
        <div className="hidden shrink-0 text-right sm:block">
          {offer ? (
            <>
              <p className="text-xs text-muted-foreground">
                {offer.status === "accepted" ? "Agreed" : offer.is_final ? "Final offer" : "Latest offer"}
              </p>
              <p className="text-base font-semibold tabular-nums text-foreground">{money(offer.amount)}</p>
              <p className="text-xs text-muted-foreground">{days(offer.delivery_days)}</p>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">No offer yet</p>
          )}
        </div>
        <div className="hidden w-32 shrink-0 text-right text-xs text-muted-foreground md:block">
          <p>{relativeTime(lastAt)}</p>
          {item.status === "active" ? (
            <p className="mt-1 inline-flex items-center gap-1 font-medium text-indigo-800">
              <Hourglass className="size-3" aria-hidden="true" />
              Ends {relativeTime(item.expires_at)}
            </p>
          ) : null}
        </div>
        <ChevronRight className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none sm:mt-0" aria-hidden="true" />
      </Link>
    </li>
  );
}

export function NegotiationList() {
  const me = useMe();
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: negotiationKeys.list(filter, page),
    queryFn: () =>
      api.get<Page<NegotiationSummary>>(withQuery("/negotiations", { status: filter === "all" ? undefined : filter, page, page_size: PAGE_SIZE })),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });

  const role = me.data?.role;
  return (
    <div className="space-y-5">
      <PageHeader title="Negotiations" description="Every room you are in, with the latest message and the number on the table." />
      <FilterTabs
        label="Filter by status"
        value={filter}
        options={FILTERS}
        onChange={(value) => {
          setFilter(value);
          setPage(1);
        }}
      />
      {query.isPending ? (
        <RowsSkeleton rows={5} className="[&>*]:h-24" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.items.length === 0 ? (
        <EmptyState
          icon={MessagesSquare}
          title={filter === "all" ? "No negotiations yet" : `No ${filter} negotiations`}
          description={
            filter !== "all"
              ? "Try another status."
              : role === "client"
                ? "Invite a freelancer from a project's proposals to open a negotiation room."
                : role === "freelancer"
                  ? "When a client invites one of your proposals, the room appears here."
                  : "Rooms appear here once clients invite proposals."
          }
        />
      ) : (
        <>
          <ul className="space-y-3" aria-busy={query.isFetching || undefined}>
            {query.data.items.map((item) => (
              <Row key={item.id} item={item} myId={me.data?.id} />
            ))}
          </ul>
          <Pagination page={page} pageSize={PAGE_SIZE} total={query.data.total} onChange={setPage} />
        </>
      )}
    </div>
  );
}
