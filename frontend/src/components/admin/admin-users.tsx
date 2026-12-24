"use client";

import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, Users } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { Pagination } from "@/components/app/pagination";
import { StatusBadge } from "@/components/app/status-badge";
import { UserAvatar } from "@/components/app/user-avatar";
import { ConfirmAction } from "@/components/dashboard/confirm-action";
import { FilterSelect, Panel, RowsSkeleton } from "@/components/dashboard/shared";
import { useDebounced } from "@/components/dashboard/use-debounced";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, errorMessage, withQuery } from "@/lib/api";
import { date, relativeTime, statusLabel } from "@/lib/format";
import type { AdminUser, Page } from "@/lib/types";

const PAGE_SIZE = 20;

export function AdminUsers({ myId }: { myId: string }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<{ user: AdminUser; action: "suspend" | "activate" } | null>(null);
  const q = useDebounced(search.trim());

  const query = useQuery({
    queryKey: ["admin", "users", q, role, status, page],
    queryFn: () => api.get<Page<AdminUser>>(withQuery("/admin/users", { q, role, status, page, page_size: PAGE_SIZE })),
    placeholderData: keepPreviousData,
  });

  const mutation = useMutation({
    mutationFn: ({ user, action }: { user: AdminUser; action: "suspend" | "activate" }) => api.post<AdminUser>(`/admin/users/${user.id}/${action}`),
    onSuccess: (_user, { user, action }) => {
      toast.success(action === "suspend" ? `${user.display_name} was suspended` : `${user.display_name} was activated`);
      setTarget(null);
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
    },
    onError: (error) => {
      toast.error(errorMessage(error, "The account could not be changed."));
      setTarget(null);
    },
  });

  const actionButton = (user: AdminUser) =>
    user.id === myId ? (
      <span className="text-xs text-muted-foreground">Your account</span>
    ) : user.status === "active" ? (
      <Button type="button" variant="destructive" className="h-9" onClick={() => setTarget({ user, action: "suspend" })} aria-label={`Suspend ${user.display_name}`}>
        Suspend
      </Button>
    ) : (
      <Button type="button" variant="outline" className="h-9" onClick={() => setTarget({ user, action: "activate" })} aria-label={`Activate ${user.display_name}`}>
        Activate
      </Button>
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <label htmlFor="admin-user-search" className="sr-only">
            Search users by name or email
          </label>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            id="admin-user-search"
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Search by name or email"
            className="h-10 bg-card pl-9"
          />
        </div>
        <FilterSelect
          id="admin-user-role"
          label="Role"
          value={role}
          onChange={(event) => {
            setRole(event.target.value);
            setPage(1);
          }}
          options={[
            { value: "", label: "All roles" },
            { value: "client", label: "Client" },
            { value: "freelancer", label: "Freelancer" },
            { value: "admin", label: "Admin" },
          ]}
        />
        <FilterSelect
          id="admin-user-status"
          label="Status"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
          }}
          options={[
            { value: "", label: "Any status" },
            { value: "active", label: "Active" },
            { value: "suspended", label: "Suspended" },
          ]}
        />
      </div>

      {query.isPending ? (
        <RowsSkeleton rows={6} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.items.length === 0 ? (
        <EmptyState icon={Users} title="No users match" description="Change the search or the filters." />
      ) : (
        <>
          <Panel bodyClassName="p-0" className="@container hidden overflow-hidden md:block">
            <Table aria-busy={query.isFetching || undefined}>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">User</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Joined</TableHead>
                  <TableHead className="@max-[50rem]:hidden">Last sign-in</TableHead>
                  <TableHead className="pr-5 text-right">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {query.data.items.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell className="max-w-56 pl-5 @min-[50rem]:max-w-80">
                      <div className="flex items-center gap-3">
                        <UserAvatar user={user} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate font-medium text-foreground">{user.display_name}</p>
                          <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>{user.role ? statusLabel(user.role) : "Not chosen"}</TableCell>
                    <TableCell>
                      <StatusBadge status={user.status} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{date(user.created_at)}</TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground @max-[50rem]:hidden">{user.last_login_at ? relativeTime(user.last_login_at) : "Never"}</TableCell>
                    <TableCell className="pr-5 text-right">{actionButton(user)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Panel>
          <ul className="space-y-3 md:hidden">
            {query.data.items.map((user) => (
              <li key={user.id} className="rounded-2xl border border-border bg-card p-4 shadow-sm">
                <div className="flex items-start gap-3">
                  <UserAvatar user={user} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-foreground">{user.display_name}</p>
                    <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {user.role ? statusLabel(user.role) : "No role"} · <span className="whitespace-nowrap">joined {date(user.created_at)}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">Last sign-in {user.last_login_at ? relativeTime(user.last_login_at) : "never"}</p>
                  </div>
                  <StatusBadge status={user.status} />
                </div>
                <div className="mt-3 flex justify-end">{actionButton(user)}</div>
              </li>
            ))}
          </ul>
          <Pagination page={page} pageSize={PAGE_SIZE} total={query.data.total} onChange={setPage} />
        </>
      )}

      <ConfirmAction
        open={target !== null}
        onOpenChange={(open) => (!open ? setTarget(null) : undefined)}
        title={target?.action === "suspend" ? `Suspend ${target.user.display_name}?` : `Activate ${target?.user.display_name ?? "this account"}?`}
        description={
          target?.action === "suspend"
            ? "They are signed out everywhere straight away and cannot sign in again until the account is activated. Their projects, proposals and contracts stay as they are."
            : "They will be able to sign in and use DealRush again."
        }
        confirmLabel={target?.action === "suspend" ? "Suspend account" : "Activate account"}
        busyLabel="Working"
        destructive={target?.action === "suspend"}
        busy={mutation.isPending}
        onConfirm={() => (target ? mutation.mutate(target) : undefined)}
      />
    </div>
  );
}
