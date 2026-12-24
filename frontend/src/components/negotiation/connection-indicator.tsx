"use client";

import { Loader2, Radio, RefreshCw, WifiOff } from "lucide-react";
import type { ConnectionState } from "@/hooks/use-negotiation-socket";
import { cn } from "@/lib/utils";

interface Props {
  state: ConnectionState;
  retryInSeconds: number | null;
  onRetry: () => void;
  /** The room is over: nothing is live and that is fine. */
  ended: boolean;
  className?: string;
}

/** Says, in words and an icon, whether updates arrive instantly or by polling. */
export function ConnectionIndicator({ state, retryInSeconds, onRetry, ended, className }: Props) {
  if (ended) return null;

  const base = "inline-flex min-h-7 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium";
  if (state === "live") {
    return (
      <span className={cn(base, "bg-emerald-50 text-emerald-800", className)} role="status">
        <Radio className="size-3.5" aria-hidden="true" />
        Live
      </span>
    );
  }
  if (state === "connecting") {
    return (
      <span className={cn(base, "bg-slate-100 text-slate-700", className)} role="status">
        <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        Connecting
      </span>
    );
  }
  if (state === "offline") {
    return (
      <span className={cn(base, "bg-rose-50 text-rose-800", className)} role="status">
        <WifiOff className="size-3.5" aria-hidden="true" />
        You are offline
      </span>
    );
  }
  return (
    <span className={cn(base, "bg-amber-50 text-amber-900", className)} role="status">
      <RefreshCw className="size-3.5" aria-hidden="true" />
      <span>
        {state === "closed" ? "Live updates off" : "Reconnecting"}
        <span className="hidden sm:inline">, refreshing every 5 s</span>
      </span>
      {state === "reconnecting" ? (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-full px-1.5 underline underline-offset-2 outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-amber-600"
        >
          Retry now{retryInSeconds ? <span className="sr-only"> (next automatic try in {retryInSeconds} seconds)</span> : null}
        </button>
      ) : null}
    </span>
  );
}
