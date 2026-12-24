import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface StatCardProps {
  label: string;
  value: ReactNode;
  icon?: LucideIcon;
  /** Small line under the value. */
  hint?: ReactNode;
  /** `highlight` is the indigo-to-violet card. Use it for one or two cards per view. */
  tone?: "default" | "highlight";
  className?: string;
}

export function StatCard({ label, value, icon: Icon, hint, tone = "default", className }: StatCardProps) {
  const highlight = tone === "highlight";
  return (
    <div
      className={cn(
        "@container relative flex min-w-0 flex-col gap-2 overflow-hidden rounded-2xl p-5",
        highlight ? "bg-brand text-white shadow-brand" : "panel",
        className,
      )}
    >
      {highlight ? (
        <span aria-hidden className="pointer-events-none absolute -right-8 -top-10 size-32 rounded-full bg-white/10" />
      ) : null}
      <div className="flex items-start justify-between gap-3">
        <p className={cn("text-sm font-semibold", highlight ? "text-white/90" : "text-foreground")}>{label}</p>
        {Icon ? (
          <span
            aria-hidden
            className={cn(
              "grid size-9 shrink-0 place-items-center rounded-full",
              highlight ? "bg-white/20 text-white" : "bg-primary text-primary-foreground",
            )}
          >
            <Icon className="size-4" />
          </span>
        ) : null}
      </div>
      <p className={cn("tabular text-2xl font-bold leading-tight tracking-tight [overflow-wrap:anywhere] @[11rem]:text-[1.75rem]", highlight ? "text-white" : "text-primary")}>
        {value}
      </p>
      {hint ? <p className={cn("text-xs", highlight ? "text-white/85" : "text-muted-foreground")}>{hint}</p> : null}
    </div>
  );
}
