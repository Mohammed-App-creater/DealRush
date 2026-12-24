"use client";

import { RotateCw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { errorMessage, isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

export interface ErrorStateProps {
  error: unknown;
  onRetry?: () => void;
  title?: string;
  className?: string;
}

function titleFor(error: unknown): string {
  if (!isApiError(error)) return "Something went wrong";
  if (error.status === 404) return "We could not find that";
  if (error.status === 403) return "You do not have access to this";
  if (error.status === 429) return "Slow down a little";
  if (error.status === 0) return "You appear to be offline";
  return "Something went wrong";
}

export function ErrorState({ error, onRetry, title, className }: ErrorStateProps) {
  return (
    <div role="alert" className={cn("flex flex-col items-center justify-center px-6 py-12 text-center", className)}>
      <span aria-hidden className="mb-4 grid size-14 place-items-center rounded-2xl bg-danger-soft text-destructive">
        <TriangleAlert className="size-6" />
      </span>
      <h3 className="text-base font-semibold text-foreground">{title ?? titleFor(error)}</h3>
      <p className="mt-1 max-w-sm text-sm leading-relaxed text-muted-foreground">{errorMessage(error)}</p>
      {onRetry ? (
        <Button variant="outline" className="mt-5" onClick={onRetry}>
          <RotateCw aria-hidden />
          Try again
        </Button>
      ) : null}
    </div>
  );
}
