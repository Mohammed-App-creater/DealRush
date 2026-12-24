import type { ReactNode } from "react";
import { AppGate } from "@/components/app/app-gate";

// Signed-in area. AppGate redirects signed-out visitors to /login and people without a role to
// /onboarding. That is a convenience: the API checks session, role and ownership on every call.
export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppGate>{children}</AppGate>;
}
