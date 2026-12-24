"use client";

import { PageHeader } from "@/components/app/page-header";
import { AdminNav } from "@/components/admin/admin-nav";
import { AdminOverview } from "@/components/admin/admin-overview";
import { ClientDashboard } from "./client-dashboard";
import { FreelancerDashboard } from "./freelancer-dashboard";
import { RoleGate } from "./role-gate";

export function DashboardView() {
  return (
    <RoleGate allow={["client", "freelancer", "admin"]}>
      {(me) =>
        me.role === "client" ? (
          <ClientDashboard />
        ) : me.role === "freelancer" ? (
          <FreelancerDashboard me={me} />
        ) : (
          <div className="space-y-5">
            <PageHeader title="Administration" description="Platform health, sign-ups and the security trail." />
            <AdminNav />
            <AdminOverview />
          </div>
        )
      }
    </RoleGate>
  );
}
