"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Send } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api";
import { applyFieldErrors } from "@/lib/forms";
import { budgetRange } from "@/lib/format";
import { projectKey } from "@/lib/queries";
import type { ProjectDetail, Proposal } from "@/lib/types";

const schema = z.object({
  price: z
    .string()
    .trim()
    .min(1, "Enter your price")
    .refine((value) => /^\d+(\.\d{1,2})?$/.test(value), "Use numbers only, for example 2400 or 2400.50")
    .refine((value) => Number(value) >= 1 && Number(value) <= 10_000_000, "Enter a price between $1 and $10,000,000"),
  delivery_days: z
    .string()
    .trim()
    .min(1, "Enter how many days you need")
    .refine((value) => /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 365, "Enter a whole number of days from 1 to 365"),
  cover_letter: z.string().trim().min(20, "Write at least 20 characters").max(5000, "Keep it under 5,000 characters"),
});
type Values = z.infer<typeof schema>;

/** A freelancer's one proposal for a project. Price and delivery can still move in the negotiation room. */
export function ProposalForm({ project }: { project: ProjectDetail }) {
  const queryClient = useQueryClient();
  const form = useForm<Values>({ resolver: zodResolver(schema), mode: "onBlur", defaultValues: { price: "", delivery_days: "", cover_letter: "" } });

  const submit = useMutation({
    mutationFn: (values: Values) =>
      api.post<Proposal>(`/projects/${project.id}/proposals`, {
        price: Number(values.price),
        delivery_days: Number(values.delivery_days),
        cover_letter: values.cover_letter,
      }),
    onSuccess: (proposal) => {
      queryClient.setQueryData<ProjectDetail>(projectKey(project.id), (current) =>
        current ? { ...current, my_proposal_id: proposal.id, proposal_count: current.proposal_count + 1 } : current,
      );
      void queryClient.invalidateQueries({ queryKey: ["proposals"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Proposal sent", { description: "The client has been notified." });
    },
    onError: (error) => {
      if (!applyFieldErrors(form, error)) toast.error(errorMessage(error, "Your proposal could not be sent."));
    },
  });

  const letter = useWatch({ control: form.control, name: "cover_letter" });

  return (
    <Form {...form}>
      <form noValidate onSubmit={form.handleSubmit((values) => submit.mutate(values))} className="grid gap-4">
        <div className="grid grid-cols-2 gap-3">
          <FormField
            control={form.control}
            name="price"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Your price (USD)</FormLabel>
                <FormControl>
                  <Input {...field} inputMode="decimal" autoComplete="off" placeholder="2400" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="delivery_days"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Delivery (days)</FormLabel>
                <FormControl>
                  <Input {...field} inputMode="numeric" autoComplete="off" placeholder="14" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        <p className="-mt-1 text-xs text-muted-foreground">
          The client&apos;s budget is {budgetRange(project.budget_min, project.budget_max)}. You may go outside it and negotiate.
        </p>
        <FormField
          control={form.control}
          name="cover_letter"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Cover letter</FormLabel>
              <FormControl>
                <Textarea {...field} rows={6} placeholder="How you would approach this project, and why your price and timing make sense." />
              </FormControl>
              <FormDescription className="tabular flex justify-between">
                <span>At least 20 characters.</span>
                <span aria-hidden>{letter.length}/5000</span>
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button type="submit" variant="gradient" disabled={submit.isPending} className="w-full">
          {submit.isPending ? <Loader2 aria-hidden className="animate-spin" /> : <Send aria-hidden />}
          {submit.isPending ? "Sending…" : "Send proposal"}
        </Button>
      </form>
    </Form>
  );
}
