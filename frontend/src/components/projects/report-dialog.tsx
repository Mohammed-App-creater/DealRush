"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { Flag, Loader2 } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api";
import { applyFieldErrors } from "@/lib/forms";

const schema = z.object({
  reason: z.string().trim().min(10, "Describe the problem in at least 10 characters").max(1000, "Keep it under 1,000 characters"),
});
type Values = z.infer<typeof schema>;

export function ReportDialog({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { reason: "" } });
  const report = useMutation({
    mutationFn: (values: Values) => api.post<unknown>(`/projects/${projectId}/report`, values),
    onSuccess: () => {
      setOpen(false);
      form.reset();
      toast.success("Report sent", { description: "An administrator will review this project." });
    },
    onError: (error) => {
      if (!applyFieldErrors(form, error)) toast.error(errorMessage(error, "Your report could not be sent."));
    },
  });

  return (
    <Dialog open={open} onOpenChange={(next) => (report.isPending ? undefined : setOpen(next))}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className="text-muted-foreground">
          <Flag aria-hidden />
          Report this project
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Report this project</DialogTitle>
          <DialogDescription>
            Tell the administrators what is wrong: spam, a scam, abusive content or anything that breaks the rules.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form noValidate onSubmit={form.handleSubmit((values) => report.mutate(values))} className="grid gap-4">
            <FormField
              control={form.control}
              name="reason"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>What is the problem?</FormLabel>
                  <FormControl>
                    <Textarea {...field} rows={5} maxLength={1000} />
                  </FormControl>
                  <FormDescription>The client is not told who reported the project.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={report.isPending}>
                Cancel
              </Button>
              <Button type="submit" disabled={report.isPending}>
                {report.isPending ? <Loader2 aria-hidden className="animate-spin" /> : null}
                {report.isPending ? "Sending…" : "Send report"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
