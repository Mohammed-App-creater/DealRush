"use client";

import { ArrowRight, CheckCircle2, KeyRound, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/app/logo";
import { homeFor } from "@/components/app/nav";
import { Button } from "@/components/ui/button";
import { loginUrl, registerUrl, useMe } from "@/lib/auth";

const COPY = {
  login: {
    title: "Welcome back",
    lead: "Pick up your negotiations where you left them.",
    action: "Continue to sign in",
    google: "Sign in with Google",
    switchText: "New to DealRush?",
    switchLabel: "Create an account",
    switchHref: "/register",
  },
  register: {
    title: "Create your DealRush account",
    lead: "One account. You choose whether you hire or deliver right after.",
    action: "Create an account",
    google: "Sign up with Google",
    switchText: "Already have an account?",
    switchLabel: "Log in",
    switchHref: "/login",
  },
} as const;

const POINTS = [
  "Compare competing proposals for every project",
  "Settle price and delivery in a live negotiation room",
  "A contract only when both sides accept the final offer",
];

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-4">
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.300-2.100 3.500-5.200 3.500-8.700Z" />
      <path fill="#34A853" d="M12 24c3.200 0 6-1.100 8-2.900l-3.900-3c-1.100.7-2.500 1.200-4.100 1.200-3.100 0-5.800-2.100-6.700-5H1.300v3.100A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.300 14.300a7.200 7.200 0 0 1 0-4.600V6.600H1.300a12 12 0 0 0 0 10.800l4-3.100Z" />
      <path fill="#EA4335" d="M12 4.800c1.800 0 3.300.6 4.600 1.800l3.400-3.400A12 12 0 0 0 1.300 6.600l4 3.100c.9-2.900 3.600-4.900 6.700-4.900Z" />
    </svg>
  );
}

/** Branded entry to the real OIDC flow. Credentials are typed on the identity provider's page, never here. */
export function AuthScreen({ mode, next, googleEnabled }: { mode: "login" | "register"; next: string | null; googleEnabled: boolean }) {
  const { data: me } = useMe();
  const copy = COPY[mode];
  const start = mode === "login" ? loginUrl(next ?? "/dashboard") : registerUrl(next ?? "/onboarding");
  const switchHref = next ? `${copy.switchHref}?next=${encodeURIComponent(next)}` : copy.switchHref;

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-brand p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <span aria-hidden className="pointer-events-none absolute -left-24 -top-24 size-96 rounded-full bg-white/10" />
        <span aria-hidden className="pointer-events-none absolute -bottom-32 -right-16 size-[28rem] rounded-full bg-white/10" />
        <Link href="/" className="relative inline-flex w-fit items-center gap-2.5 rounded-lg text-xl font-extrabold tracking-tight" aria-label="DealRush home">
          <span aria-hidden className="grid size-9 place-items-center rounded-xl bg-white/20">
            <svg viewBox="0 0 32 32" className="size-6"><path d="M8 12.5h11.5l-3.200-3.200M24 19.5H12.500l3.200 3.200" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
          DealRush
        </Link>
        <div className="relative max-w-md">
          <h2 className="text-4xl font-extrabold leading-tight tracking-tight">Every deal starts with an offer and ends with two acceptances.</h2>
          <ul className="mt-8 flex flex-col gap-4 text-base text-white/95">
            {POINTS.map((point) => (
              <li key={point} className="flex items-start gap-3">
                <CheckCircle2 aria-hidden className="mt-0.5 size-5 shrink-0" />
                {point}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-sm text-white/90">DealRush records agreements and milestones. It does not move money.</p>
      </aside>

      <main id="main" className="flex flex-col items-center justify-center px-4 py-10 sm:px-8">
        <div className="mb-8 lg:hidden">
          <Logo />
        </div>
        <div className="panel w-full max-w-md p-6 sm:p-8">
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground">{copy.title}</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{copy.lead}</p>

          {me ? (
            <div className="mt-6 rounded-xl bg-secondary p-4">
              <p className="text-sm text-foreground">
                You are signed in as <span className="font-semibold">{me.display_name}</span>.
              </p>
              <Button asChild variant="gradient" className="mt-3 w-full">
                <Link href={homeFor(me.role)}>
                  {me.role ? "Open dashboard" : "Finish setup"}
                  <ArrowRight aria-hidden />
                </Link>
              </Button>
            </div>
          ) : (
            <div className="mt-6 flex flex-col gap-3">
              <Button asChild variant="gradient" size="lg" className="w-full">
                <a href={start}>
                  <KeyRound aria-hidden />
                  {copy.action}
                </a>
              </Button>
              {googleEnabled ? (
                <Button asChild variant="outline" size="lg" className="w-full bg-card">
                  <a href={`${start}&idp=google`}>
                    <GoogleMark />
                    {copy.google}
                  </a>
                </Button>
              ) : null}
            </div>
          )}

          <p className="mt-6 flex items-start gap-2.5 rounded-xl bg-muted p-3 text-xs leading-relaxed text-muted-foreground">
            <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
            <span>
              You {mode === "login" ? "enter" : "choose"} your email and password on our identity page (Keycloak), then come straight back.
              This site never handles your password.
            </span>
          </p>

          <p className="mt-6 text-center text-sm text-muted-foreground">
            {copy.switchText}{" "}
            <Link href={switchHref} className="font-semibold text-primary underline-offset-4 hover:underline">
              {copy.switchLabel}
            </Link>
          </p>
        </div>
        <Link href="/" className="mt-6 text-sm font-medium text-muted-foreground underline-offset-4 hover:text-primary hover:underline">
          Back to the home page
        </Link>
      </main>
    </div>
  );
}
