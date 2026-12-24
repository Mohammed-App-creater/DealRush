import type { Metadata } from "next";
import { CompareProposals } from "@/components/proposals/compare-proposals";

export const metadata: Metadata = { title: "Compare proposals" };

export default async function ProjectProposalsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CompareProposals key={id} projectId={id} />;
}
