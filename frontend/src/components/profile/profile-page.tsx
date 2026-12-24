"use client";

import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { useMe } from "@/lib/auth";
import { AccountSection } from "./account-section";
import { ClientProfileForm, FreelancerProfileForm } from "./profile-forms";
import { SessionsSection } from "./sessions-section";

export function ProfilePage() {
  const { data: me } = useMe();
  if (!me) return null; // The app gate only renders this page for a signed-in user.

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Profile"
        description="How you appear to others, and where you are signed in."
        actions={
          me.role === "freelancer" ? (
            <Button asChild variant="outline" className="bg-card">
              <Link href={`/freelancers/${me.id}`}>
                <ExternalLink aria-hidden />
                View public profile
              </Link>
            </Button>
          ) : null
        }
      />
      <div className="grid gap-6">
        <AccountSection me={me} />
        {me.role === "freelancer" || me.role === "client" ? (
          <section className="panel p-5 sm:p-6" aria-labelledby="role-profile-title">
            <h2 id="role-profile-title" className="text-base font-bold text-foreground">
              {me.role === "freelancer" ? "Freelancer profile" : "Client profile"}
            </h2>
            <p className="mb-5 mt-1 text-sm text-muted-foreground">
              {me.role === "freelancer"
                ? "Public. Clients see it in the freelancer directory and next to your proposals."
                : "Freelancers see this when they look at who is behind a project."}
            </p>
            {me.role === "freelancer" ? <FreelancerProfileForm /> : <ClientProfileForm />}
          </section>
        ) : null}
        <SessionsSection />
      </div>
    </div>
  );
}
