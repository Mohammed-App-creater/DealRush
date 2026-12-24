"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, BriefcaseBusiness, Check, Loader2, PenTool } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { ErrorState } from "@/components/app/error-state";
import { Logo } from "@/components/app/logo";
import { homeFor } from "@/components/app/nav";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage, isApiError } from "@/lib/api";
import { meKey, useLogout, useMe } from "@/lib/auth";
import { applyFieldErrors } from "@/lib/forms";
import type { Me } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ClientProfileForm, FreelancerProfileForm } from "./profile-forms";

const schema = z.object({
  role: z.enum(["client", "freelancer"], { error: "Choose how you will use DealRush" }),
  display_name: z.string().trim().min(2, "Enter at least 2 characters").max(80, "Keep your name under 80 characters"),
});
type Values = z.infer<typeof schema>;

const ROLES = [
  { value: "client", icon: BriefcaseBusiness, title: "I want to hire", body: "Publish projects, compare proposals and negotiate with freelancers." },
  { value: "freelancer", icon: PenTool, title: "I want to work", body: "Browse projects, send proposals and negotiate your price and delivery." },
] as const;

function Steps({ current }: { current: 1 | 2 }) {
  const steps = ["Your role", "Your profile"];
  return (
    <ol className="mb-6 flex items-center gap-3 text-sm" aria-label="Setup progress">
      {steps.map((label, index) => {
        const step = index + 1;
        const done = step < current;
        return (
          <li key={label} className="flex items-center gap-2" aria-current={step === current ? "step" : undefined}>
            <span
              className={cn(
                "tabular grid size-7 place-items-center rounded-full text-xs font-bold",
                done ? "bg-success-soft text-success" : step === current ? "bg-primary text-white" : "bg-secondary text-muted-foreground",
              )}
            >
              {done ? <Check aria-hidden className="size-4" /> : step}
            </span>
            <span className={cn("font-semibold", step === current ? "text-foreground" : "text-muted-foreground")}>
              <span className="sr-only">Step {step} of 2{done ? ", done" : ""}: </span>
              {label}
            </span>
            {step < steps.length ? <span aria-hidden className="mx-1 h-px w-8 bg-border" /> : null}
          </li>
        );
      })}
    </ol>
  );
}

export function Onboarding() {
  const { data: me, isPending, error, refetch } = useMe();
  const router = useRouter();
  const [stage, setStage] = useState<"role" | "profile">("role");

  // Signed out: sign in first. Role already chosen on arrival: nothing to do here.
  useEffect(() => {
    if (isPending || error) return;
    if (me === null) router.replace("/login?next=%2Fonboarding");
    else if (me?.role && stage === "role") router.replace(homeFor(me.role));
  }, [me, isPending, error, stage, router]);

  let body;
  if (error) {
    body = <ErrorState error={error} onRetry={() => void refetch()} />;
  } else if (isPending || !me || (me.role && stage === "role")) {
    body = (
      <div className="grid gap-4" role="status" aria-busy="true">
        <span className="sr-only">Loading…</span>
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  } else if (stage === "role") {
    body = <RoleStep me={me} onDone={() => setStage("profile")} />;
  } else {
    const home = homeFor(me.role);
    const skip = (
      <Button asChild variant="ghost">
        <Link href={home}>Skip for now</Link>
      </Button>
    );
    body = (
      <>
        <Steps current={2} />
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
          {me.role === "freelancer" ? "Tell clients what you do" : "Tell freelancers who you are"}
        </h1>
        <p className="mb-6 mt-2 text-sm leading-relaxed text-muted-foreground">
          {me.role === "freelancer"
            ? "Clients see this next to every proposal you send. You can change it at any time."
            : "A short description helps freelancers price their proposals. You can change it at any time."}
        </p>
        {me.role === "freelancer" ? (
          <FreelancerProfileForm submitLabel="Save and continue" secondary={skip} onSaved={() => router.push(home)} />
        ) : (
          <ClientProfileForm submitLabel="Save and continue" secondary={skip} onSaved={() => router.push(home)} />
        )}
      </>
    );
  }

  return (
    <main id="main" className="flex min-h-dvh flex-col items-center px-4 py-10 sm:py-14">
      <Logo />
      <div className="panel mt-8 w-full max-w-2xl p-6 sm:p-8">{body}</div>
    </main>
  );
}

function RoleStep({ me, onDone }: { me: Me; onDone: () => void }) {
  const queryClient = useQueryClient();
  const logout = useLogout();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { role: undefined, display_name: me.display_name ?? "" },
  });

  const submit = useMutation({
    mutationFn: (values: Values) => api.post<Me>("/me/onboarding", values),
    onSuccess: (updated) => {
      onDone();
      queryClient.setQueryData(meKey, updated);
    },
    onError: (error) => {
      if (isApiError(error) && error.status === 409) {
        // The role was already chosen (another tab, perhaps). Reload the account and move on.
        void queryClient.invalidateQueries({ queryKey: meKey });
        return;
      }
      if (!applyFieldErrors(form, error)) toast.error(errorMessage(error, "We could not finish setting up your account."));
    },
  });

  return (
    <Form {...form}>
      <form noValidate onSubmit={form.handleSubmit((values) => submit.mutate(values))} className="grid gap-6">
        <div>
          <Steps current={1} />
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground">How will you use DealRush?</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            This decides what you can do here. The choice is permanent for this account, so pick the side you are on.
          </p>
        </div>

        <FormField
          control={form.control}
          name="role"
          render={({ field, fieldState }) => (
            <fieldset aria-describedby={fieldState.error ? "role-error" : undefined}>
              <legend className="sr-only">Your role</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {ROLES.map((role) => {
                  const checked = field.value === role.value;
                  return (
                    <label
                      key={role.value}
                      className={cn(
                        "relative flex cursor-pointer flex-col gap-2 rounded-2xl border-2 bg-card p-5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring",
                        checked ? "border-primary bg-secondary" : "border-border hover:border-primary/50",
                      )}
                    >
                      <input
                        type="radio"
                        name={field.name}
                        value={role.value}
                        checked={checked}
                        onChange={() => field.onChange(role.value)}
                        onBlur={field.onBlur}
                        className="sr-only"
                      />
                      <span className="flex items-center justify-between">
                        <span aria-hidden className={cn("grid size-11 place-items-center rounded-xl", checked ? "bg-primary text-white" : "bg-secondary text-primary")}>
                          <role.icon className="size-5" />
                        </span>
                        <span aria-hidden className={cn("grid size-6 place-items-center rounded-full border-2", checked ? "border-primary bg-primary text-white" : "border-input")}>
                          {checked ? <Check className="size-3.5" /> : null}
                        </span>
                      </span>
                      <span className="text-base font-bold text-foreground">{role.title}</span>
                      <span className="text-sm leading-relaxed text-muted-foreground">{role.body}</span>
                    </label>
                  );
                })}
              </div>
              {fieldState.error ? (
                <p id="role-error" role="alert" className="mt-2 text-xs font-medium text-destructive">
                  {fieldState.error.message}
                </p>
              ) : null}
            </fieldset>
          )}
        />

        <FormField
          control={form.control}
          name="display_name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Display name</FormLabel>
              <FormControl>
                <Input {...field} autoComplete="name" maxLength={80} />
              </FormControl>
              <FormDescription>Shown on your projects, proposals and in negotiation rooms.</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <Button type="button" variant="ghost" onClick={() => logout.mutate()} disabled={logout.isPending}>
            Sign out
          </Button>
          <Button type="submit" variant="gradient" disabled={submit.isPending}>
            {submit.isPending ? <Loader2 aria-hidden className="animate-spin" /> : null}
            {submit.isPending ? "Setting up…" : "Continue"}
            {submit.isPending ? null : <ArrowRight aria-hidden />}
          </Button>
        </div>
      </form>
    </Form>
  );
}
