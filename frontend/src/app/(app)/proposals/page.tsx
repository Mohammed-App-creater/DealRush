import type { Metadata } from "next";
import { MyProposalsPage } from "@/components/proposals/my-proposals";

export const metadata: Metadata = { title: "My proposals" };

export default function ProposalsPage() {
  return <MyProposalsPage />;
}
