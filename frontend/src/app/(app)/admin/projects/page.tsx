import type { Metadata } from "next";
import { AdminProjects } from "@/components/admin/admin-projects";

export const metadata: Metadata = { title: "Admin: projects" };

export default function Page() {
  return <AdminProjects />;
}
