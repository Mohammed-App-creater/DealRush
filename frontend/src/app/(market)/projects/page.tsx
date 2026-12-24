import type { Metadata } from "next";
import { Suspense } from "react";
import { Marketplace } from "@/components/projects/marketplace";

export const metadata: Metadata = {
  title: "Browse projects",
  description: "Open freelance projects on DealRush. Filter by category, budget and skills, then send a proposal.",
};

export default function ProjectsPage() {
  return (
    <Suspense>
      <Marketplace />
    </Suspense>
  );
}
