"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Lock } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage, isApiError } from "@/lib/api";
import { applyFieldErrors } from "@/lib/forms";
import { CATEGORIES } from "@/lib/format";
import { projectKey } from "@/lib/queries";
import type { Category, ProjectDetail } from "@/lib/types";
import { SkillPicker } from "./skill-picker";

const amount = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `Enter the ${label} budget`)
    .refine((value) => /^\d+(\.\d{1,2})?$/.test(value), "Use numbers only, for example 1500")
    .refine((value) => Number(value) >= 1 && Number(value) <= 10_000_000, "Enter an amount between $1 and $10,000,000");

const CATEGORY_VALUES = CATEGORIES.map((category) => category.value) as [Category, ...Category[]];

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

const schema = z
  .object({
    title: z.string().trim().min(5, "Write at least 5 characters").max(160, "Keep the title under 160 characters"),
    summary: z.string().trim().min(10, "Write at least 10 characters").max(300, "Keep the summary under 300 characters"),
    description: z.string().trim().min(20, "Write at least 20 characters").max(10_000, "Keep the description under 10,000 characters"),
    category: z.enum(CATEGORY_VALUES, { error: "Choose a category" }),
    budget_min: amount("minimum"),
    budget_max: amount("maximum"),
    deadline: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a deadline")
      .refine((value) => value > todayUtc(), "The deadline must be after today"),
    skill_ids: z.array(z.string()).max(12, "Choose up to 12 skills"),
  })
  .refine((values) => !(Number(values.budget_max) < Number(values.budget_min)), {
    path: ["budget_max"],
    message: "The maximum must be at least the minimum",
  });
type Values = z.infer<typeof schema>;

/** A date field is a whole day; the deadline is the end of that day, UTC. */
const toDeadline = (day: string) => `${day}T23:59:59Z`;

export interface ProjectFormProps {
  /** Present when editing. */
  project?: ProjectDetail;
}

/**
 * Create and edit. When editing a project that already has proposals, budget and category are
 * frozen: freelancers priced their proposals against them. Those fields are shown locked and
 * are left out of the request.
 */
export function ProjectForm({ project }: ProjectFormProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const skillsLabel = useId();
  const editing = !!project;
  const frozen = editing && project.proposal_count > 0;
  const [intent, setIntent] = useState<"draft" | "open">("open");

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    mode: "onBlur",
    defaultValues: {
      title: project?.title ?? "",
      summary: project?.summary ?? "",
      description: project?.description ?? "",
      category: project?.category,
      budget_min: project ? String(project.budget_min) : "",
      budget_max: project ? String(project.budget_max) : "",
      deadline: project ? project.deadline.slice(0, 10) : "",
      skill_ids: project?.skills.map((skill) => skill.id) ?? [],
    },
  });

  const save = useMutation({
    mutationFn: ({ values, status }: { values: Values; status: "draft" | "open" }) => {
      const base = {
        title: values.title,
        summary: values.summary,
        description: values.description,
        deadline: toDeadline(values.deadline),
        skill_ids: values.skill_ids,
      };
      const terms = { category: values.category, budget_min: Number(values.budget_min), budget_max: Number(values.budget_max) };
      if (!editing) return api.post<ProjectDetail>("/projects", { ...base, ...terms, status });
      return api.patch<ProjectDetail>(`/projects/${project.id}`, frozen ? base : { ...base, ...terms });
    },
    onSuccess: (saved, { status }) => {
      queryClient.setQueryData(projectKey(saved.id), saved);
      void queryClient.invalidateQueries({ queryKey: ["projects"], refetchType: "inactive" });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success(editing ? "Changes saved" : status === "draft" ? "Draft saved" : "Project published");
      router.push(`/projects/${saved.id}`);
    },
    onError: (error) => {
      if (applyFieldErrors(form, error)) return;
      if (isApiError(error) && error.code === "project_terms_frozen") {
        toast.error("A proposal arrived while you were editing, so budget and category are now locked. Reload the page to continue.");
        return;
      }
      toast.error(errorMessage(error, "The project could not be saved."));
    },
  });

  const submit = (status: "draft" | "open") =>
    form.handleSubmit((values) => {
      setIntent(status);
      save.mutate({ values, status });
    });

  const summary = useWatch({ control: form.control, name: "summary" });
  const pendingDraft = save.isPending && intent === "draft";
  const pendingOpen = save.isPending && intent === "open";

  return (
    <Form {...form}>
      <form noValidate onSubmit={submit("open")} className="grid gap-6">
        <section className="panel grid gap-5 p-5 sm:p-6" aria-labelledby="project-basics">
          <h2 id="project-basics" className="text-base font-bold text-foreground">The work</h2>
          <FormField
            control={form.control}
            name="title"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Title <span aria-hidden className="text-destructive">*</span></FormLabel>
                <FormControl>
                  <Input {...field} required maxLength={160} placeholder="Redesign the checkout of an online ceramics shop" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="summary"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Short summary <span aria-hidden className="text-destructive">*</span></FormLabel>
                <FormControl>
                  <Textarea {...field} required rows={2} maxLength={300} placeholder="One or two sentences that appear on the project card." />
                </FormControl>
                <FormDescription className="tabular flex justify-between">
                  <span>Shown in search results.</span>
                  <span aria-hidden>{summary.length}/300</span>
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="description"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Full description <span aria-hidden className="text-destructive">*</span></FormLabel>
                <FormControl>
                  <Textarea {...field} required rows={9} placeholder="Goals, scope, what you will provide, what done looks like. The clearer this is, the closer the proposals will be to each other." />
                </FormControl>
                <FormDescription>Plain text. Line breaks are kept.</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="skill_ids"
            render={({ field, fieldState }) => (
              <FormItem>
                <p id={skillsLabel} className="text-sm font-medium leading-none text-foreground">Skills needed</p>
                <SkillPicker value={field.value} onChange={field.onChange} max={12} labelledBy={skillsLabel} invalid={!!fieldState.error} />
                <FormMessage />
              </FormItem>
            )}
          />
        </section>

        <section className="panel grid gap-5 p-5 sm:p-6" aria-labelledby="project-terms">
          <div>
            <h2 id="project-terms" className="text-base font-bold text-foreground">Terms</h2>
            {frozen ? (
              <p className="mt-2 flex items-start gap-2 rounded-xl bg-warning-soft p-3 text-sm leading-relaxed text-warning" role="note">
                <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span>
                  Budget and category are locked because {project.proposal_count === 1 ? "a freelancer has" : `${project.proposal_count} freelancers have`} already
                  priced a proposal against them. You can still change the deadline, texts and skills.
                </span>
              </p>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">
                The budget is a range freelancers aim for. The agreed price is settled in the negotiation room.
              </p>
            )}
          </div>
          <FormField
            control={form.control}
            name="category"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Category <span aria-hidden className="text-destructive">*</span></FormLabel>
                <Select value={field.value ?? ""} onValueChange={field.onChange} disabled={frozen}>
                  <FormControl>
                    <SelectTrigger className="w-full sm:w-72" onBlur={field.onBlur}>
                      <SelectValue placeholder="Choose a category" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {CATEGORIES.map((category) => (
                      <SelectItem key={category.value} value={category.value}>{category.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
          <div className="grid gap-5 sm:grid-cols-3">
            <FormField
              control={form.control}
              name="budget_min"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Minimum budget (USD) <span aria-hidden className="text-destructive">*</span></FormLabel>
                  <FormControl>
                    <Input {...field} required inputMode="decimal" autoComplete="off" placeholder="1500" disabled={frozen} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="budget_max"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Maximum budget (USD) <span aria-hidden className="text-destructive">*</span></FormLabel>
                  <FormControl>
                    <Input {...field} required inputMode="decimal" autoComplete="off" placeholder="3000" disabled={frozen} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="deadline"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Deadline <span aria-hidden className="text-destructive">*</span></FormLabel>
                  <FormControl>
                    <Input {...field} required type="date" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
        </section>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
          <Button asChild variant="ghost">
            <Link href={editing ? `/projects/${project.id}` : "/projects/mine"}>Cancel</Link>
          </Button>
          {editing ? (
            <Button type="submit" variant="gradient" disabled={save.isPending}>
              {save.isPending ? <Loader2 aria-hidden className="animate-spin" /> : null}
              {save.isPending ? "Saving…" : "Save changes"}
            </Button>
          ) : (
            <>
              <Button type="button" variant="outline" className="bg-card" disabled={save.isPending} onClick={submit("draft")}>
                {pendingDraft ? <Loader2 aria-hidden className="animate-spin" /> : null}
                {pendingDraft ? "Saving…" : "Save as draft"}
              </Button>
              <Button type="submit" variant="gradient" disabled={save.isPending}>
                {pendingOpen ? <Loader2 aria-hidden className="animate-spin" /> : null}
                {pendingOpen ? "Publishing…" : "Publish project"}
              </Button>
            </>
          )}
        </div>
      </form>
    </Form>
  );
}
