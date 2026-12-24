import type { Metadata } from "next";
import { Suspense } from "react";
import { FreelancerDirectory } from "@/components/freelancers/freelancer-directory";

export const metadata: Metadata = { title: "Find freelancers", description: "Freelancers on DealRush, with their skills, rates and completed contracts." };

export default function FreelancersPage() {
  return (
    <Suspense>
      <FreelancerDirectory />
    </Suspense>
  );
}
