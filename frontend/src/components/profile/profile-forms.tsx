"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useId, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { ErrorState } from "@/components/app/error-state";
import { SkillPicker } from "@/components/projects/skill-picker";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api";
import { applyFieldErrors } from "@/lib/forms";
import type { ClientProfile, FreelancerProfile } from "@/lib/types";

const optionalUrl = z
  .string()
  .trim()
  .max(300, "Keep the link under 300 characters")
  .refine((value) => value === "" || /^https?:\/\/[^\s.]+\.[^\s]+$/i.test(value), "Enter a full link, starting with https://");

const freelancerSchema = z.object({
  headline: z.string().trim().max(160, "Keep the headline under 160 characters"),
  bio: z.string().trim().max(5000, "Keep the bio under 5,000 characters"),
  hourly_rate: z
    .string()
    .trim()
    .refine((value) => value === "" || (/^\d+(\.\d{1,2})?$/.test(value) && Number(value) >= 1 && Number(value) <= 10000), "Enter a rate between $1 and $10,000, or leave it empty"),
  location: z.string().trim().max(120, "Keep the location under 120 characters"),
  portfolio_url: optionalUrl,
  skill_ids: z.array(z.string()).max(20, "Choose up to 20 skills"),
});
type FreelancerValues = z.infer<typeof freelancerSchema>;

const clientSchema = z.object({
  company_name: z.string().trim().max(160, "Keep the name under 160 characters"),
  bio: z.string().trim().max(5000, "Keep the description under 5,000 characters"),
  location: z.string().trim().max(120, "Keep the location under 120 characters"),
  website: optionalUrl,
});
type ClientValues = z.infer<typeof clientSchema>;

interface ProfileFormProps {
  submitLabel?: string;
  onSaved?: () => void;
  /** Rendered beside the submit button, for example a "Skip for now" link. */
  secondary?: ReactNode;
}

function FormSkeleton() {
  return (
    <div className="grid gap-5" role="status" aria-busy="true">
      <span className="sr-only">Loading your profile…</span>
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-28 w-full" />
      <div className="grid gap-5 sm:grid-cols-2">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    </div>
  );
}

function Actions({ pending, label, secondary }: { pending: boolean; label: string; secondary?: ReactNode }) {
  return (
    <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:items-center sm:justify-end">
      {secondary}
      <Button type="submit" variant="gradient" disabled={pending}>
        {pending ? <Loader2 aria-hidden className="animate-spin" /> : null}
        {pending ? "Saving…" : label}
      </Button>
    </div>
  );
}

export function FreelancerProfileForm(props: ProfileFormProps) {
  const query = useQuery({ queryKey: ["me", "freelancer-profile"], queryFn: () => api.get<FreelancerProfile>("/me/freelancer-profile") });
  if (query.isPending) return <FormSkeleton />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return <FreelancerFields profile={query.data} {...props} />;
}

function FreelancerFields({ profile, submitLabel = "Save profile", onSaved, secondary }: ProfileFormProps & { profile: FreelancerProfile }) {
  const queryClient = useQueryClient();
  const skillsLabel = useId();
  const form = useForm<FreelancerValues>({
    resolver: zodResolver(freelancerSchema),
    mode: "onBlur",
    defaultValues: {
      headline: profile.headline ?? "",
      bio: profile.bio ?? "",
      hourly_rate: profile.hourly_rate === null ? "" : String(profile.hourly_rate),
      location: profile.location ?? "",
      portfolio_url: profile.portfolio_url ?? "",
      skill_ids: profile.skills.map((skill) => skill.id),
    },
  });
  const save = useMutation({
    mutationFn: (values: FreelancerValues) =>
      api.put<FreelancerProfile>("/me/freelancer-profile", {
        headline: values.headline,
        bio: values.bio,
        hourly_rate: values.hourly_rate === "" ? null : Number(values.hourly_rate),
        location: values.location || null,
        portfolio_url: values.portfolio_url || null,
        skill_ids: values.skill_ids,
      }),
    onSuccess: (saved) => {
      queryClient.setQueryData(["me", "freelancer-profile"], saved);
      void queryClient.invalidateQueries({ queryKey: ["freelancers"] });
      toast.success("Profile saved");
      onSaved?.();
    },
    onError: (error) => {
      if (!applyFieldErrors(form, error)) toast.error(errorMessage(error, "Your profile could not be saved."));
    },
  });

  return (
    <Form {...form}>
      <form noValidate onSubmit={form.handleSubmit((values) => save.mutate(values))} className="grid gap-5">
        <FormField
          control={form.control}
          name="headline"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Headline</FormLabel>
              <FormControl>
                <Input {...field} placeholder="Product designer for commerce teams" maxLength={160} />
              </FormControl>
              <FormDescription>One line that clients see next to your name.</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="bio"
          render={({ field }) => (
            <FormItem>
              <FormLabel>About you</FormLabel>
              <FormControl>
                <Textarea {...field} rows={5} placeholder="What you do best, the kind of projects you take, how you work." />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField
            control={form.control}
            name="hourly_rate"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Hourly rate (USD)</FormLabel>
                <FormControl>
                  <Input {...field} inputMode="decimal" placeholder="65" autoComplete="off" />
                </FormControl>
                <FormDescription>Optional. A reference point, not a fixed price.</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="location"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Location</FormLabel>
                <FormControl>
                  <Input {...field} placeholder="Lisbon, Portugal" autoComplete="address-level2" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        <FormField
          control={form.control}
          name="portfolio_url"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Portfolio link</FormLabel>
              <FormControl>
                <Input {...field} type="url" inputMode="url" placeholder="https://" autoComplete="url" />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="skill_ids"
          render={({ field, fieldState }) => (
            <FormItem>
              <p id={skillsLabel} className="text-sm font-medium leading-none text-foreground">Skills</p>
              <SkillPicker value={field.value} onChange={field.onChange} max={20} labelledBy={skillsLabel} invalid={!!fieldState.error} />
              <FormMessage />
            </FormItem>
          )}
        />
        <Actions pending={save.isPending} label={submitLabel} secondary={secondary} />
      </form>
    </Form>
  );
}

export function ClientProfileForm(props: ProfileFormProps) {
  const query = useQuery({ queryKey: ["me", "client-profile"], queryFn: () => api.get<ClientProfile>("/me/client-profile") });
  if (query.isPending) return <FormSkeleton />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return <ClientFields profile={query.data} {...props} />;
}

function ClientFields({ profile, submitLabel = "Save profile", onSaved, secondary }: ProfileFormProps & { profile: ClientProfile }) {
  const queryClient = useQueryClient();
  const form = useForm<ClientValues>({
    resolver: zodResolver(clientSchema),
    mode: "onBlur",
    defaultValues: {
      company_name: profile.company_name ?? "",
      bio: profile.bio ?? "",
      location: profile.location ?? "",
      website: profile.website ?? "",
    },
  });
  const save = useMutation({
    mutationFn: (values: ClientValues) =>
      api.put<ClientProfile>("/me/client-profile", {
        company_name: values.company_name,
        bio: values.bio,
        location: values.location || null,
        website: values.website || null,
      }),
    onSuccess: (saved) => {
      queryClient.setQueryData(["me", "client-profile"], saved);
      toast.success("Profile saved");
      onSaved?.();
    },
    onError: (error) => {
      if (!applyFieldErrors(form, error)) toast.error(errorMessage(error, "Your profile could not be saved."));
    },
  });

  return (
    <Form {...form}>
      <form noValidate onSubmit={form.handleSubmit((values) => save.mutate(values))} className="grid gap-5">
        <FormField
          control={form.control}
          name="company_name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Company or team name</FormLabel>
              <FormControl>
                <Input {...field} placeholder="Leave empty if you hire as an individual" autoComplete="organization" maxLength={160} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="bio"
          render={({ field }) => (
            <FormItem>
              <FormLabel>About your work</FormLabel>
              <FormControl>
                <Textarea {...field} rows={5} placeholder="What you build, and what kind of help you usually look for." />
              </FormControl>
              <FormDescription>Freelancers read this before they price a proposal.</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField
            control={form.control}
            name="location"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Location</FormLabel>
                <FormControl>
                  <Input {...field} placeholder="Toronto, Canada" autoComplete="address-level2" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="website"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Website</FormLabel>
                <FormControl>
                  <Input {...field} type="url" inputMode="url" placeholder="https://" autoComplete="url" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        <Actions pending={save.isPending} label={submitLabel} secondary={secondary} />
      </form>
    </Form>
  );
}
