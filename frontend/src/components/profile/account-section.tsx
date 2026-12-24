"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { StatusBadge } from "@/components/app/status-badge";
import { UserAvatar } from "@/components/app/user-avatar";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { api, errorMessage } from "@/lib/api";
import { meKey } from "@/lib/auth";
import { applyFieldErrors } from "@/lib/forms";
import { date, statusLabel } from "@/lib/format";
import type { Me } from "@/lib/types";

const schema = z.object({
  display_name: z.string().trim().min(2, "Enter at least 2 characters").max(80, "Keep your name under 80 characters"),
});
type Values = z.infer<typeof schema>;

export function AccountSection({ me }: { me: Me }) {
  const queryClient = useQueryClient();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { display_name: me.display_name } });
  const save = useMutation({
    mutationFn: (values: Values) => api.patch<Me>("/me", values),
    onSuccess: (updated) => {
      queryClient.setQueryData(meKey, updated);
      form.reset({ display_name: updated.display_name });
      toast.success("Display name updated");
    },
    onError: (error) => {
      if (!applyFieldErrors(form, error)) toast.error(errorMessage(error, "Your name could not be updated."));
    },
  });

  return (
    <section className="panel p-5 sm:p-6" aria-labelledby="account-title">
      <div className="flex flex-wrap items-center gap-4">
        <UserAvatar user={me} size="lg" />
        <div className="min-w-0 flex-[1_1_10rem]">
          <h2 id="account-title" className="truncate text-lg font-bold text-foreground">{me.display_name}</h2>
          <p className="truncate text-sm text-muted-foreground">{me.email}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {me.role ? <StatusBadge status="open" label={`${statusLabel(me.role)} account`} /> : null}
          <StatusBadge status={me.status} />
        </div>
      </div>
      <Form {...form}>
        <form noValidate onSubmit={form.handleSubmit((values) => save.mutate(values))} className="mt-6 grid gap-4 border-t border-border pt-6 sm:grid-cols-[1fr_auto] sm:items-start">
          <FormField
            control={form.control}
            name="display_name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Display name</FormLabel>
                <FormControl>
                  <Input {...field} autoComplete="name" maxLength={80} />
                </FormControl>
                <FormDescription>
                  Member since {date(me.created_at)}. Your email and password are managed on the sign-in page.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <Button type="submit" variant="outline" className="bg-card sm:mt-[1.375rem]" disabled={save.isPending || !form.formState.isDirty}>
            {save.isPending ? <Loader2 aria-hidden className="animate-spin" /> : null}
            {save.isPending ? "Saving…" : "Save name"}
          </Button>
        </form>
      </Form>
    </section>
  );
}
