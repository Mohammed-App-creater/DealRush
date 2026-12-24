import type { Metadata } from "next";
import { Onboarding } from "@/components/profile/onboarding";

export const metadata: Metadata = { title: "Set up your account" };

export default function OnboardingPage() {
  return <Onboarding />;
}
