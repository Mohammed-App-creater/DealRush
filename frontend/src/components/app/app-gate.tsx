"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { isApiError } from "@/lib/api";
import { useLogout, useMe } from "@/lib/auth";
import { AppShell } from "./app-shell";
import { ErrorState } from "./error-state";
import { ShellSkeleton } from "./shell-skeleton";

/**
 * Convenience guard for signed-in pages: nobody signed in goes to /login, people who have not
 * picked a role go to /onboarding. The API enforces the real rules on every request.
 */
export function AppGate({ children }: { children: ReactNode }) {
  const { data: me, isPending, error, refetch } = useMe();
  const router = useRouter();
  const pathname = usePathname();
  const logout = useLogout();

  const signedOut = !isPending && !error && me === null;
  const needsRole = !!me && me.role === null;

  useEffect(() => {
    if (signedOut) {
      const next = pathname + window.location.search;
      router.replace(`/login?next=${encodeURIComponent(next)}`);
    } else if (needsRole) {
      router.replace("/onboarding");
    }
  }, [signedOut, needsRole, pathname, router]);

  if (error) {
    const suspended = isApiError(error) && error.code === "account_suspended";
    return (
      <div className="grid min-h-dvh place-items-center p-6">
        <div className="panel w-full max-w-md">
          <ErrorState
            error={error}
            title={suspended ? "This account is suspended" : undefined}
            onRetry={suspended ? undefined : () => void refetch()}
          />
          {suspended ? (
            <div className="-mt-6 flex justify-center pb-10">
              <Button variant="outline" onClick={() => logout.mutate()} disabled={logout.isPending}>
                Sign out
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  if (isPending || !me || me.role === null) return <ShellSkeleton />;
  return <AppShell>{children}</AppShell>;
}
