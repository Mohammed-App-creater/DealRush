"use client";

import { useEffect, useState } from "react";

export interface Countdown {
  /** Milliseconds left, never negative. Null until mounted, so server and client render the same. */
  remainingMs: number | null;
  expired: boolean;
  /** Under one hour left. */
  urgent: boolean;
  /** "1d 04h 12m", "03h 12m 09s", "04m 09s" */
  label: string;
  /** Sentence for screen readers, minute precision so it does not chatter. */
  spoken: string;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days > 0) return `${days}d ${pad(hours)}h ${pad(minutes)}m`;
  if (hours > 0) return `${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;
  return `${pad(minutes)}m ${pad(seconds)}s`;
}

function spokenRemaining(ms: number): string {
  const totalMinutes = Math.floor(ms / 60_000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  const parts: string[] = [];
  if (days) parts.push(`${days} ${days === 1 ? "day" : "days"}`);
  if (hours) parts.push(`${hours} ${hours === 1 ? "hour" : "hours"}`);
  if (!days && (minutes || !hours)) parts.push(totalMinutes < 1 ? "less than a minute" : `${minutes} ${minutes === 1 ? "minute" : "minutes"}`);
  return `${parts.join(" ")} left`;
}

/** Ticks once a second while `active`. Calls `onExpire` once when the deadline passes while mounted. */
export function useNegotiationCountdown(expiresAt: string | undefined, active: boolean, onExpire?: () => void): Countdown {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-off read of the local clock after mount
    setNow(Date.now());
    if (!active || !expiresAt) return;
    const deadline = new Date(expiresAt).getTime();
    if (deadline <= Date.now()) return;
    let fired = false;
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= deadline && !fired) {
        fired = true;
        clearInterval(timer);
        onExpire?.();
      }
    }, 1000);
    return () => clearInterval(timer);
    // onExpire is intentionally not a dependency: a new callback identity must not restart the clock.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expiresAt, active]);

  if (!expiresAt || now === null) {
    return { remainingMs: null, expired: false, urgent: false, label: "--", spoken: "" };
  }
  const remainingMs = Math.max(0, new Date(expiresAt).getTime() - now);
  const expired = remainingMs === 0;
  return {
    remainingMs,
    expired,
    urgent: !expired && remainingMs < 3_600_000,
    label: expired ? "00m 00s" : formatRemaining(remainingMs),
    spoken: expired ? "Time is up" : spokenRemaining(remainingMs),
  };
}
