import Link from "next/link";
import { cn } from "@/lib/utils";

/** Two arrows meeting: an offer and a counteroffer. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-8", className)}>
      <defs>
        <linearGradient id="dr-logo" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--brand-from)" />
          <stop offset="1" stopColor="var(--brand-to)" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#dr-logo)" />
      <path d="M8 12.5h11.5l-3.2-3.2M24 19.5H12.500l3.2 3.2" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Logo({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={cn("inline-flex items-center gap-2.5 rounded-lg", className)} aria-label="DealRush home">
      <LogoMark />
      <span className="text-lg font-extrabold tracking-tight text-foreground">
        Deal<span className="text-primary">Rush</span>
      </span>
    </Link>
  );
}
