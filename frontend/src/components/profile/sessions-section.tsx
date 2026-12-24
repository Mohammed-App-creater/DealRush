"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Laptop, Loader2, LogOut, MonitorSmartphone, Smartphone } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/api";
import { useLogout } from "@/lib/auth";
import { dateTime, relativeTime } from "@/lib/format";
import type { SessionInfo } from "@/lib/types";

const sessionsKey = ["auth", "sessions"] as const;

/** "Chrome on Windows" from a user-agent string. Good enough to tell your devices apart. */
function describeAgent(agent: string): { label: string; mobile: boolean } {
  const browser = /Edg\//.test(agent) ? "Edge" : /OPR\//.test(agent) ? "Opera" : /Firefox\//.test(agent) ? "Firefox" : /Chrome\//.test(agent) ? "Chrome" : /Safari\//.test(agent) ? "Safari" : null;
  const system = /Windows/.test(agent) ? "Windows" : /Android/.test(agent) ? "Android" : /iPhone|iPad|iOS/.test(agent) ? "iOS" : /Mac OS X|Macintosh/.test(agent) ? "macOS" : /Linux/.test(agent) ? "Linux" : null;
  const mobile = /Mobile|Android|iPhone|iPad/.test(agent);
  if (!browser && !system) return { label: agent ? agent.slice(0, 60) : "Unknown device", mobile };
  return { label: [browser ?? "Browser", system ? `on ${system}` : ""].join(" ").trim(), mobile };
}

export function SessionsSection() {
  const queryClient = useQueryClient();
  const logout = useLogout();
  const [confirmAll, setConfirmAll] = useState(false);
  const sessions = useQuery({ queryKey: sessionsKey, queryFn: () => api.get<SessionInfo[]>("/auth/sessions") });

  const revoke = useMutation({
    mutationFn: (id: string) => api.delete<void>(`/auth/sessions/${id}`),
    onSuccess: (_result, id) => {
      queryClient.setQueryData<SessionInfo[]>(sessionsKey, (current) => current?.filter((session) => session.id !== id));
      toast.success("Session signed out");
    },
    onError: (error) => toast.error(errorMessage(error, "That session could not be signed out.")),
  });
  const revokeOthers = useMutation({
    mutationFn: () => api.delete<void>("/auth/sessions"),
    onSuccess: () => {
      queryClient.setQueryData<SessionInfo[]>(sessionsKey, (current) => current?.filter((session) => session.current));
      toast.success("Signed out everywhere else");
    },
    onError: (error) => toast.error(errorMessage(error, "The other sessions could not be signed out.")),
  });

  const others = sessions.data?.filter((session) => !session.current).length ?? 0;

  return (
    <section className="panel p-5 sm:p-6" aria-labelledby="sessions-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-[1_1_16rem]">
          <h2 id="sessions-title" className="text-base font-bold text-foreground">Active sessions</h2>
          <p className="mt-1 max-w-xl text-sm text-muted-foreground">
            Every browser where you are signed in. If you do not recognise one, sign it out and change your password.
          </p>
        </div>
        <Button variant="outline" className="bg-card" disabled={others === 0 || revokeOthers.isPending} onClick={() => setConfirmAll(true)}>
          <MonitorSmartphone aria-hidden />
          Sign out everywhere else
        </Button>
      </div>

      <div className="mt-5">
        {sessions.isPending ? (
          <ul className="divide-y divide-border" role="status" aria-busy="true">
            <li className="sr-only">Loading sessions…</li>
            {Array.from({ length: 2 }, (_, index) => (
              <li key={index} className="flex items-center gap-3 py-4">
                <Skeleton className="size-10 rounded-xl" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3 w-56" />
                </div>
              </li>
            ))}
          </ul>
        ) : sessions.error ? (
          <ErrorState error={sessions.error} title="Sessions could not be loaded" onRetry={() => void sessions.refetch()} />
        ) : sessions.data.length === 0 ? (
          <EmptyState icon={Laptop} title="No active sessions" description="Sessions appear here after you sign in." />
        ) : (
          <ul className="divide-y divide-border">
            {sessions.data.map((session) => {
              const device = describeAgent(session.user_agent);
              const Icon = device.mobile ? Smartphone : Laptop;
              const busy = revoke.isPending && revoke.variables === session.id;
              return (
                <li key={session.id} className="flex flex-wrap items-center gap-3 py-4">
                  <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary">
                    <Icon className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
                      {device.label}
                      {session.current ? <span className="rounded-full bg-success-soft px-2 py-0.5 text-xs font-semibold text-success">This browser</span> : null}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {session.ip} · signed in {dateTime(session.created_at)} · last active {relativeTime(session.last_seen_at)}
                    </p>
                  </div>
                  {session.current ? (
                    <Button variant="outline" size="sm" className="bg-card" onClick={() => logout.mutate(undefined, { onError: (error) => toast.error(errorMessage(error)) })} disabled={logout.isPending}>
                      {logout.isPending ? <Loader2 aria-hidden className="animate-spin" /> : <LogOut aria-hidden />}
                      Sign out
                    </Button>
                  ) : (
                    <Button variant="destructive" size="sm" onClick={() => revoke.mutate(session.id)} disabled={busy}>
                      {busy ? <Loader2 aria-hidden className="animate-spin" /> : null}
                      Sign out<span className="sr-only"> {device.label}, {session.ip}</span>
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <ConfirmDialog
        open={confirmAll}
        onOpenChange={setConfirmAll}
        title="Sign out everywhere else?"
        description={`${others} other ${others === 1 ? "session" : "sessions"} will be signed out immediately. This browser stays signed in.`}
        confirmLabel="Sign out the others"
        destructive
        onConfirm={() => revokeOthers.mutateAsync()}
      />
    </section>
  );
}
