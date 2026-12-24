"use client";

import type { ReactNode } from "react";
import { AppShell } from "@/components/app/app-shell";
import { ShellSkeleton } from "@/components/app/shell-skeleton";
import { useMe } from "@/lib/auth";
import { PublicFooter } from "./public-footer";
import { PublicHeader } from "./public-header";

/**
 * Frame for pages that work signed in and signed out (marketplace, project, freelancers).
 * Signed-in people with a role keep the app sidebar; everyone else gets the public header.
 * `hasSession` (a session cookie exists) lets signed-out visitors skip the loading frame.
 */
export function MarketShell({ hasSession, children }: { hasSession: boolean; children: ReactNode }) {
  const { data: me, isPending } = useMe();

  if (hasSession && isPending) return <ShellSkeleton />;
  if (me?.role) return <AppShell>{children}</AppShell>;

  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader />
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 outline-none sm:px-6 lg:px-8">
        {children}
      </main>
      <PublicFooter />
    </div>
  );
}
