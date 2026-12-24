"use client";

import { TriangleAlert, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { loginUrl } from "@/lib/auth";

interface Notice {
  title: string;
  body: string;
  /** Whether signing in again can help. */
  retry: boolean;
}

// Fixed text per known code. The query parameter itself is never rendered.
const NOTICES: Record<string, Notice> = {
  login_expired: { title: "That sign-in took too long", body: "The sign-in page was open for more than ten minutes, so we stopped it to be safe. Start again.", retry: true },
  login_cancelled: { title: "Sign-in was cancelled", body: "You left the sign-in page before finishing. Nothing was changed.", retry: true },
  login_failed: { title: "We could not sign you in", body: "Something did not match while completing the sign-in. Please try once more.", retry: true },
  auth_unavailable: { title: "Sign-in is unavailable right now", body: "Our identity service did not answer. Give it a minute and try again.", retry: true },
  account_suspended: { title: "This account is suspended", body: "An administrator has suspended this account, so you cannot sign in with it.", retry: false },
  account_conflict: { title: "This email already belongs to another account", body: "Sign in the way you did the first time, for example with your password instead of Google.", retry: true },
  role_mismatch: { title: "Your account needs attention", body: "The role on this account does not match our records, so we did not sign you in. Contact an administrator.", retry: false },
};
const GENERIC: Notice = { title: "We could not sign you in", body: "Something went wrong during sign-in. Please try again.", retry: true };

/** Shown on the landing page when the API sends a failed sign-in back as `/?auth_error=<code>`. */
export function AuthErrorNotice() {
  const params = useSearchParams();
  const code = params.get("auth_error");
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    if (code === null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- capture the notice, then clean the URL
    setNotice(Object.hasOwn(NOTICES, code) ? NOTICES[code] : GENERIC);
    // Drop the parameter so a reload or a shared link does not show the alert again.
    const url = new URL(window.location.href);
    url.searchParams.delete("auth_error");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, [code]);

  if (!notice) return null;
  return (
    <div className="mx-auto w-full max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">
      <div role="alert" className="flex flex-col gap-4 rounded-2xl border border-destructive/30 bg-danger-soft p-4 sm:flex-row sm:items-center sm:p-5">
        <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-card text-destructive">
          <TriangleAlert className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-foreground">{notice.title}</p>
          <p className="mt-0.5 text-sm leading-relaxed text-foreground/85">{notice.body}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {notice.retry ? (
            <Button asChild>
              <a href={loginUrl("/dashboard")}>Try signing in again</a>
            </Button>
          ) : null}
          <Button variant="ghost" size="icon" aria-label="Dismiss this message" onClick={() => setNotice(null)}>
            <X aria-hidden className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
