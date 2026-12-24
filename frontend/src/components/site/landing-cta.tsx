"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { homeFor } from "@/components/app/nav";
import { Button } from "@/components/ui/button";
import { useMe } from "@/lib/auth";

/** Primary calls to action. Signed-in people are sent to where they can actually act. */
export function LandingCta({ tone = "light" }: { tone?: "light" | "onBrand" }) {
  const { data: me } = useMe();
  const primaryHref = me ? (me.role === "client" ? "/projects/new" : homeFor(me.role)) : "/register";
  const primaryLabel = me ? (me.role === "client" ? "Post a project" : me.role ? "Open dashboard" : "Finish setup") : "Post a project";
  return (
    <div className="flex flex-col gap-3 sm:flex-row">
      {tone === "onBrand" ? (
        <Button asChild size="lg" className="bg-white text-primary hover:bg-white/90">
          <Link href={primaryHref}>
            {primaryLabel}
            <ArrowRight aria-hidden />
          </Link>
        </Button>
      ) : (
        <Button asChild size="lg" variant="gradient">
          <Link href={primaryHref}>
            {primaryLabel}
            <ArrowRight aria-hidden />
          </Link>
        </Button>
      )}
      <Button
        asChild
        size="lg"
        variant="outline"
        className={tone === "onBrand" ? "border-white/40 bg-white/10 text-white hover:bg-white/20 hover:text-white" : "bg-card"}
      >
        <Link href="/projects">Browse projects</Link>
      </Button>
    </div>
  );
}
