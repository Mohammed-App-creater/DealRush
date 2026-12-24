import Link from "next/link";
import { ArrowUpRight, type LucideIcon } from "lucide-react";

/** The gradient card from the reference: one number that needs attention, and where to act on it. */
export function HighlightCard({ label, value, hint, href, linkLabel, icon: Icon }: { label: string; value: string; hint: string; href: string; linkLabel: string; icon: LucideIcon }) {
  return (
    <Link
      href={href}
      aria-label={`${label}: ${value}. ${linkLabel}`}
      className="group relative flex min-h-32 flex-col justify-between overflow-hidden rounded-2xl bg-brand p-5 text-white shadow-md shadow-indigo-500/20 outline-none transition-shadow hover:shadow-lg hover:shadow-indigo-500/30 focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 motion-reduce:transition-none"
    >
      {/* Diagonal facets, as in the reference */}
      <span className="pointer-events-none absolute -right-8 -top-10 h-40 w-40 rotate-45 rounded-3xl bg-white/10" aria-hidden="true" />
      <span className="pointer-events-none absolute -bottom-14 right-16 h-32 w-32 rotate-45 rounded-3xl bg-white/[0.07]" aria-hidden="true" />
      <div className="relative flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-white">{label}</p>
        <span className="flex size-9 items-center justify-center rounded-xl bg-white/15">
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </div>
      <div className="relative mt-3 flex items-end justify-between gap-3">
        <div>
          <p className="text-3xl font-semibold tabular-nums tracking-tight">{value}</p>
          <p className="mt-0.5 text-xs text-white/90">{hint}</p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-indigo-700">
          {linkLabel}
          <ArrowUpRight className="size-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 motion-reduce:transition-none" aria-hidden="true" />
        </span>
      </div>
    </Link>
  );
}
