"use client";

import { Hourglass, TimerOff } from "lucide-react";
import type { Countdown } from "@/hooks/use-negotiation-countdown";
import { cn } from "@/lib/utils";

interface Props {
  countdown: Countdown;
  /** False once the room is agreed, rejected, expired or cancelled. */
  running: boolean;
  size?: "sm" | "lg";
  className?: string;
}

/** Time left to reach a deal. The digits tick visually; assistive tech gets a minute-level label instead of a stream. */
export function CountdownChip({ countdown, running, size = "sm", className }: Props) {
  if (!running) return null;
  const { expired, urgent, label, spoken } = countdown;
  const Icon = expired ? TimerOff : Hourglass;
  return (
    <span
      role="timer"
      aria-label={expired ? "Time is up" : `Time left to agree: ${spoken}`}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full font-semibold tabular-nums",
        size === "lg" ? "px-3.5 py-1.5 text-base" : "px-2.5 py-1 text-xs",
        expired
          ? "bg-slate-200 text-slate-800"
          : urgent
            ? "bg-rose-50 text-rose-800 ring-1 ring-inset ring-rose-200"
            : "bg-indigo-50 text-indigo-900",
        className,
      )}
    >
      <Icon className={size === "lg" ? "size-4" : "size-3.5"} aria-hidden="true" />
      <span aria-hidden="true">{expired ? "Time is up" : label}</span>
      {urgent && !expired ? <span aria-hidden="true" className="font-medium">left</span> : null}
    </span>
  );
}
