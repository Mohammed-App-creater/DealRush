import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { MarketShell } from "@/components/site/market-shell";

// Pages here work signed in and signed out.
export default async function MarketLayout({ children }: { children: ReactNode }) {
  const hasSession = (await cookies()).has("__Host-dr_session");
  return <MarketShell hasSession={hasSession}>{children}</MarketShell>;
}
