import { statusLabel } from "@/lib/format";
import { cn } from "@/lib/utils";

type Tone = "success" | "info" | "warning" | "violet" | "danger" | "neutral";

const TONES: Record<Tone, string> = {
  success: "bg-success-soft text-success",
  info: "bg-info-soft text-info",
  warning: "bg-warning-soft text-warning",
  violet: "bg-violet-soft text-violet",
  danger: "bg-danger-soft text-destructive",
  neutral: "bg-neutral-soft text-muted-foreground",
};

/** Covers every status enum in lib/types.ts, plus audit severities. */
const STATUS_TONE: Record<string, Tone> = {
  // in motion
  open: "info",
  submitted: "info",
  in_progress: "warning",
  pending: "warning",
  negotiating: "violet",
  active: "success",
  // settled well
  accepted: "success",
  agreed: "success",
  approved: "success",
  completed: "success",
  resolved: "success",
  // settled badly
  rejected: "danger",
  cancelled: "danger",
  removed: "danger",
  suspended: "danger",
  critical: "danger",
  // quiet
  draft: "neutral",
  withdrawn: "neutral",
  superseded: "neutral",
  expired: "neutral",
  dismissed: "neutral",
  info: "neutral",
  warning: "warning",
};

export interface StatusBadgeProps {
  status: string;
  /** Overrides the text; the colour still follows `status`. */
  label?: string;
  className?: string;
}

export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  const tone = STATUS_TONE[status] ?? "neutral";
  return (
    <span
      className={cn(
        "inline-flex h-6 w-fit shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-semibold",
        TONES[tone],
        className,
      )}
    >
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {label ?? statusLabel(status)}
    </span>
  );
}
