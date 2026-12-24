"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ShieldX } from "lucide-react";
import { ErrorState } from "@/components/app/error-state";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/lib/auth";
import type { Me, Role } from "@/lib/types";
import { cn } from "@/lib/utils";
import { SkeletonPanel } from "./shared";

const ROLE_NAME: Record<Role, string> = { client: "clients", freelancer: "freelancers", admin: "administrators" };

/**
 * Keeps a page from rendering for the wrong role. This is a courtesy, not security:
 * the API enforces roles on every request.
 */
export function RoleGate({ allow, children }: { allow: Role[]; children: (me: Me) => ReactNode }) {
  const me = useMe();
  if (me.isPending) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading">
        <Skeleton className="h-9 w-64 bg-indigo-100/80" />
        <Skeleton className="h-4 w-96 max-w-full bg-indigo-100/50" />
        <SkeletonPanel className="h-64" lines={4} />
      </div>
    );
  }
  if (me.isError) return <ErrorState error={me.error} onRetry={() => void me.refetch()} />;
  if (!me.data) return null; // signed out: the API layer is already sending the browser to sign in
  if (!me.data.role || !allow.includes(me.data.role)) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
        <span className="mx-auto flex size-11 items-center justify-center rounded-full bg-slate-100 text-slate-700">
          <ShieldX className="size-5" aria-hidden="true" />
        </span>
        <h1 className="mt-3 text-base font-semibold text-foreground">This page is for {allow.map((role) => ROLE_NAME[role]).join(" and ")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">Your account does not have access to it.</p>
        <Link href="/dashboard" className={cn(buttonVariants({ variant: "outline" }), "mt-4 h-10 px-4")}>
          Back to dashboard
        </Link>
      </div>
    );
  }
  return <>{children(me.data)}</>;
}
