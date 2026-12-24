import type { Metadata } from "next";
import { AuthScreen } from "@/components/site/auth-screen";
import { safeNext } from "@/lib/forms";

export const metadata: Metadata = { title: "Log in" };

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  const raw = Array.isArray(next) ? next[0] : next;
  // Only same-site paths survive; the API checks again before it redirects.
  // Read at request time, so the container can switch it on without a rebuild.
  const googleEnabled = process.env["NEXT_PUBLIC_GOOGLE_ENABLED"] === "true";
  return <AuthScreen googleEnabled={googleEnabled} mode="login" next={raw ? safeNext(raw, "") || null : null} />;
}
