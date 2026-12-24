import type { ReactNode, SelectHTMLAttributes } from "react";
import { ChevronDown } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** The white rounded panel every dashboard-style view is built from. */
export function Panel({
  title,
  description,
  action,
  children,
  className,
  bodyClassName,
  titleId,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  titleId?: string;
}) {
  return (
    <section className={cn("panel min-w-0", className)} aria-labelledby={title && titleId ? titleId : undefined}>
      {title ? (
        <div className="flex items-start justify-between gap-3 px-5 pt-5">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold text-foreground">
              {title}
            </h2>
            {description ? <p className="mt-0.5 text-sm text-muted-foreground">{description}</p> : null}
          </div>
          {action ? <div className="shrink-0">{action}</div> : null}
        </div>
      ) : null}
      <div className={cn("p-5", title && "pt-4", bodyClassName)}>{children}</div>
    </section>
  );
}

/** Native select: best keyboard and mobile behaviour for short filter lists. */
export function FilterSelect({
  label,
  options,
  className,
  hideLabel,
  id,
  ...props
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, "children"> & {
  label: string;
  hideLabel?: boolean;
  id: string;
  options: { value: string; label: string }[];
}) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <label htmlFor={id} className={cn("shrink-0 text-sm text-muted-foreground", hideLabel && "sr-only")}>
        {label}
      </label>
      <div className="relative min-w-0 flex-1">
        <select
          id={id}
          className="h-10 w-full min-w-36 appearance-none rounded-lg border border-input bg-card pl-3 pr-9 text-sm text-foreground outline-none focus-visible:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/40"
          {...props}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      </div>
    </div>
  );
}

/** Segmented filter. Buttons with aria-pressed, so the choice is announced, not only coloured. */
export function FilterTabs<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn("-mx-1 flex max-w-full gap-1 overflow-x-auto px-1 py-1", className)}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(option.value)}
            className={cn(
              "min-h-9 shrink-0 rounded-full border px-3.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-1 motion-reduce:transition-none",
              selected ? "border-indigo-600 bg-indigo-600 text-white" : "border-border bg-card text-slate-700 hover:bg-muted",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Loading placeholder shaped like a panel. The page ground and the muted skeleton tone are almost the
 * same colour, so a bare skeleton block is invisible there: this one is a white panel with tinted bars.
 */
export function SkeletonPanel({ className, lines = 2 }: { className?: string; lines?: number }) {
  return (
    <div className={cn("panel flex flex-col gap-3 overflow-hidden p-5", className)}>
      <Skeleton className="h-4 w-2/5 max-w-40 shrink-0 bg-indigo-100/80" />
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn("h-3 shrink-0 bg-indigo-100/50", i % 2 ? "w-3/5" : "w-4/5")} />
      ))}
    </div>
  );
}

export function RowsSkeleton({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("space-y-3", className)} aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="panel flex h-16 w-full flex-col justify-center gap-2.5 overflow-hidden px-5">
          <Skeleton className="h-3.5 w-2/5 max-w-56 bg-indigo-100/80" />
          <Skeleton className="h-3 w-3/5 max-w-96 bg-indigo-100/50" />
        </div>
      ))}
    </div>
  );
}

/** For StatCard: reserves two label lines, so the numbers of a row share a baseline when one label wraps. */
export const statCardClass = "[&>div:first-child]:min-h-10";

/** Small inline link styled like the reference's "View all". */
export const viewAllClass =
  "rounded text-sm font-medium text-indigo-700 underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-indigo-500";

/** Links arrive from the API as data. Only same-site paths are followed. */
export function safeLink(link: string | null | undefined): string | null {
  return link && link.startsWith("/") && !link.startsWith("//") ? link : null;
}
