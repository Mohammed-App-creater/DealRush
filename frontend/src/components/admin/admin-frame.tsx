"use client";

import type { ReactNode } from "react";
import { PageHeader } from "@/components/app/page-header";
import { RoleGate } from "@/components/dashboard/role-gate";
import { AdminNav } from "./admin-nav";

export function AdminFrame({ children }: { children: ReactNode }) {
  return (
    <RoleGate allow={["admin"]}>
      {() => (
        <div className="space-y-5">
          <PageHeader title="Administration" description="Accounts, projects, reports and the security trail." />
          <AdminNav />
          {children}
        </div>
      )}
    </RoleGate>
  );
}
