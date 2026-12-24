"use client";

import { useState } from "react";
import Link from "next/link";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BellOff, CheckCheck } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { FilterTabs, RowsSkeleton, safeLink } from "@/components/dashboard/shared";
import { Button } from "@/components/ui/button";
import { api, errorMessage, withQuery } from "@/lib/api";
import { dateTime, relativeTime, statusLabel } from "@/lib/format";
import type { Notification, Page } from "@/lib/types";
import { cn } from "@/lib/utils";
import { notificationIcon, notificationKeys } from "./notification-shared";

const PAGE_SIZE = 20;

export function NotificationList() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [page, setPage] = useState(1);
  const unreadOnly = filter === "unread";

  const query = useQuery({
    queryKey: notificationKeys.list(unreadOnly, page),
    queryFn: () => api.get<Page<Notification>>(withQuery("/notifications", { unread: unreadOnly ? true : undefined, page, page_size: PAGE_SIZE })),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
  const count = useQuery({ queryKey: notificationKeys.unreadCount, queryFn: () => api.get<{ count: number }>("/notifications/unread-count") });

  const refresh = () => void queryClient.invalidateQueries({ queryKey: notificationKeys.all });
  const markRead = useMutation({
    mutationFn: (id: string) => api.post<unknown>(`/notifications/${id}/read`),
    onSettled: refresh,
    onError: (error) => toast.error(errorMessage(error, "Could not mark it as read.")),
  });
  const markAll = useMutation({
    mutationFn: () => api.post<void>("/notifications/read-all"),
    onSuccess: () => toast.success("All notifications marked as read"),
    onError: (error) => toast.error(errorMessage(error, "Could not mark them as read.")),
    onSettled: refresh,
  });

  const unread = count.data?.count ?? 0;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Notifications"
        description={unread > 0 ? `${unread} unread` : "You are all caught up."}
        actions={
          unread > 0 ? (
            <Button type="button" variant="outline" className="h-10 px-4" onClick={() => markAll.mutate()} disabled={markAll.isPending}>
              <CheckCheck className="size-4" aria-hidden="true" />
              {markAll.isPending ? "Marking" : "Mark all as read"}
            </Button>
          ) : undefined
        }
      />
      <FilterTabs
        label="Show"
        value={filter}
        onChange={(value) => {
          setFilter(value);
          setPage(1);
        }}
        options={[
          { value: "all", label: "All" },
          { value: "unread", label: "Unread" },
        ]}
      />
      {query.isPending ? (
        <RowsSkeleton rows={6} className="[&>*]:h-20" />
      ) : query.isError ? (
        <div className="panel">
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        </div>
      ) : query.data.items.length === 0 ? (
        <div className="panel">
          <EmptyState icon={BellOff} title={unreadOnly ? "No unread notifications" : "No notifications yet"} description={unreadOnly ? "Everything has been read." : "Proposals, offers, messages and contract updates will show up here."} />
        </div>
      ) : (
        <>
          <ul className="panel divide-y divide-border overflow-hidden" aria-busy={query.isFetching || undefined}>
            {query.data.items.map((notification) => {
              const Icon = notificationIcon(notification.type);
              const isUnread = !notification.read_at;
              const href = safeLink(notification.link);
              const typeLabel = statusLabel(notification.type);
              return (
                <li key={notification.id} className={cn("flex items-start gap-3 px-4 py-4 sm:px-5", isUnread && "bg-secondary/40")}>
                  <span className={cn("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full", isUnread ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className={cn("text-sm text-foreground", isUnread ? "font-semibold" : "font-medium")}>
                      {isUnread ? <span className="sr-only">Unread: </span> : null}
                      {notification.title}
                    </p>
                    <p className="mt-0.5 break-words text-sm text-muted-foreground">{notification.body}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {typeLabel.toLowerCase() === notification.title.trim().toLowerCase() ? null : `${typeLabel} · `}
                      <time dateTime={notification.created_at} title={dateTime(notification.created_at)}>{relativeTime(notification.created_at)}</time>
                    </p>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                      {href ? (
                        <Link
                          href={href}
                          onClick={() => (isUnread ? markRead.mutate(notification.id) : undefined)}
                          className="rounded text-sm font-medium text-primary underline-offset-4 hover:underline"
                          aria-label={`Open: ${notification.title}`}
                        >
                          Open
                        </Link>
                      ) : null}
                      {isUnread ? (
                        <button type="button" onClick={() => markRead.mutate(notification.id)} className="rounded text-sm font-medium text-foreground/80 underline-offset-4 hover:underline" aria-label={`Mark as read: ${notification.title}`}>
                          Mark as read
                        </button>
                      ) : null}
                    </div>
                  </div>
                  {isUnread ? <span className="mt-2 size-2 shrink-0 rounded-full bg-primary" aria-hidden="true" /> : null}
                </li>
              );
            })}
          </ul>
          <Pagination page={page} pageSize={PAGE_SIZE} total={query.data.total} onChange={setPage} />
        </>
      )}
    </div>
  );
}
