"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import { safeLink } from "@/components/dashboard/shared";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/api";
import { useMe } from "@/lib/auth";
import { relativeTime } from "@/lib/format";
import type { Notification, Page } from "@/lib/types";
import { cn } from "@/lib/utils";
import { notificationIcon, notificationKeys } from "./notification-shared";

const POLL_MS = 30_000;

/** Bell with unread count. Polls while the tab is visible; the popover shows the latest few. */
export function NotificationBell() {
  const me = useMe();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const signedIn = Boolean(me.data?.role);

  const count = useQuery({
    queryKey: notificationKeys.unreadCount,
    queryFn: () => api.get<{ count: number }>("/notifications/unread-count"),
    enabled: signedIn,
    refetchInterval: POLL_MS,
    refetchOnWindowFocus: true,
    staleTime: 10_000,
  });
  const preview = useQuery({
    queryKey: notificationKeys.preview,
    queryFn: () => api.get<Page<Notification>>("/notifications?page=1&page_size=6"),
    enabled: signedIn && open,
    staleTime: 0,
  });

  const refresh = () => void queryClient.invalidateQueries({ queryKey: notificationKeys.all });
  const markRead = useMutation({ mutationFn: (id: string) => api.post<unknown>(`/notifications/${id}/read`), onSettled: refresh });
  const markAll = useMutation({ mutationFn: () => api.post<void>("/notifications/read-all"), onSettled: refresh });

  const unread = count.data?.count ?? 0;
  const badge = unread > 99 ? "99+" : String(unread);

  const openNotification = (notification: Notification) => {
    if (!notification.read_at) markRead.mutate(notification.id);
    setOpen(false);
    const href = safeLink(notification.link);
    if (href) router.push(href);
  };

  if (!signedIn) return null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications, none unread"}
        className="relative flex size-10 items-center justify-center rounded-full text-foreground/80 transition-colors hover:bg-muted hover:text-foreground motion-reduce:transition-none"
      >
        <Bell className="size-5" aria-hidden="true" />
        {unread > 0 ? (
          <span aria-hidden="true" className="absolute right-0.5 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold leading-none text-primary-foreground ring-2 ring-card tabular-nums">
            {badge}
          </span>
        ) : null}
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="w-[min(24rem,calc(100vw-1.5rem))] gap-0 overflow-hidden rounded-2xl p-0">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-foreground">
            Notifications {unread > 0 ? <span className="font-normal text-muted-foreground">· {unread} unread</span> : null}
          </h2>
          {unread > 0 ? (
            <button
              type="button"
              onClick={() => markAll.mutate()}
              disabled={markAll.isPending}
              className="inline-flex items-center gap-1 rounded text-xs font-medium text-primary underline-offset-2 hover:underline disabled:opacity-60"
            >
              <CheckCheck className="size-3.5" aria-hidden="true" />
              Mark all read
            </button>
          ) : null}
        </div>

        <div className="max-h-[min(26rem,60dvh)] overflow-y-auto">
          {preview.isPending ? (
            <div className="space-y-3 p-4" aria-busy="true" aria-label="Loading notifications">
              {Array.from({ length: 3 }, (_, i) => (
                <Skeleton key={i} className="h-12 w-full rounded-lg" />
              ))}
            </div>
          ) : preview.isError ? (
            <div className="p-4 text-sm" role="alert">
              <p className="text-foreground">{errorMessage(preview.error, "Notifications could not be loaded.")}</p>
              <button type="button" onClick={() => void preview.refetch()} className="mt-1 rounded font-medium text-primary underline-offset-2 hover:underline">
                Try again
              </button>
            </div>
          ) : preview.data.items.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">Nothing yet. Proposals, offers and contract updates will show up here.</p>
          ) : (
            <ul className="divide-y divide-border">
              {preview.data.items.map((notification) => {
                const Icon = notificationIcon(notification.type);
                const isUnread = !notification.read_at;
                return (
                  <li key={notification.id}>
                    <button
                      type="button"
                      onClick={() => openNotification(notification)}
                      className={cn("flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-muted focus-visible:-outline-offset-2 motion-reduce:transition-none", isUnread && "bg-secondary/50")}
                    >
                      <span className={cn("mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full", isUnread ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
                        <Icon className="size-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={cn("block text-sm text-foreground", isUnread ? "font-semibold" : "font-medium")}>
                          {isUnread ? <span className="sr-only">Unread: </span> : null}
                          {notification.title}
                        </span>
                        <span className="line-clamp-2 break-words text-xs text-muted-foreground">{notification.body}</span>
                        <span className="mt-0.5 block text-[11px] text-muted-foreground">{relativeTime(notification.created_at)}</span>
                      </span>
                      {isUnread ? <span className="mt-2 size-2 shrink-0 rounded-full bg-primary" aria-hidden="true" /> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="border-t border-border p-2">
          <Link href="/notifications" onClick={() => setOpen(false)} className="flex h-9 items-center justify-center rounded-lg text-sm font-medium text-primary hover:bg-muted">
            See all notifications
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
