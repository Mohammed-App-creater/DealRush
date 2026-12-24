"use client";

import { ShieldAlert } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/app/empty-state";
import { homeFor } from "@/components/app/nav";
import { Button } from "@/components/ui/button";
import { useMe } from "@/lib/auth";
import type { Role } from "@/lib/types";

/** Shows `children` to one role and a plain explanation to everyone else. The API enforces the same rule. */
export function OnlyRole({ role, what, children }: { role: Role; what: string; children: ReactNode }) {
  const { data: me } = useMe();
  if (!me) return null;
  if (me.role === role) return <>{children}</>;
  return (
    <div className="panel">
      <EmptyState
        icon={ShieldAlert}
        title={`Only ${role}s can ${what}`}
        description={`You are signed in with a ${me.role ?? "new"} account.`}
        action={
          <Button asChild variant="outline">
            <Link href={homeFor(me.role)}>Back to your dashboard</Link>
          </Button>
        }
      />
    </div>
  );
}
