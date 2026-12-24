import type { Metadata } from "next";
import { FreelancerProfile } from "@/components/freelancers/freelancer-profile";

export const metadata: Metadata = { title: "Freelancer profile" };

export default async function FreelancerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <FreelancerProfile id={id} />;
}
