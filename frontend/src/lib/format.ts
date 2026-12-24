import type { Category } from "./types";

const LOCALE = "en-US";

const wholeDollars = new Intl.NumberFormat(LOCALE, { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const withCents = new Intl.NumberFormat(LOCALE, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat(LOCALE, { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 });
const dateFormat = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const dateTimeFormat = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const relative = new Intl.RelativeTimeFormat(LOCALE, { numeric: "auto" });
const numberFormat = new Intl.NumberFormat(LOCALE);

/** $1,200 or $1,200.50. Cents only when there are some. */
export function money(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return Number.isInteger(value) ? wholeDollars.format(value) : withCents.format(value);
}

/** $12.4K, for tight spaces such as chart axes. */
export function moneyCompact(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return compact.format(value);
}

export function budgetRange(min: number, max: number): string {
  return min === max ? money(min) : `${money(min)} – ${money(max)}`;
}

export function number(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return numberFormat.format(value);
}

function parse(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** 12 Jun 2026 style calendar date (UTC, so a deadline reads the same everywhere). */
export function date(value: string | Date | null | undefined): string {
  const parsed = parse(value);
  return parsed ? dateFormat.format(parsed) : "—";
}

/** Date and time in the viewer's time zone. */
export function dateTime(value: string | Date | null | undefined): string {
  const parsed = parse(value);
  return parsed ? dateTimeFormat.format(parsed) : "—";
}

const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 31_536_000],
  ["month", 2_592_000],
  ["week", 604_800],
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
];

/** "3 hours ago", "in 2 days", "just now". */
export function relativeTime(value: string | Date | null | undefined, now: Date = new Date()): string {
  const parsed = parse(value);
  if (!parsed) return "—";
  const seconds = Math.round((parsed.getTime() - now.getTime()) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return "just now";
  for (const [unit, size] of STEPS) {
    if (abs >= size) return relative.format(Math.trunc(seconds / size), unit);
  }
  return relative.format(Math.sign(seconds), "minute");
}

export function days(count: number): string {
  return `${count} ${count === 1 ? "day" : "days"}`;
}

export const CATEGORIES: { value: Category; label: string }[] = [
  { value: "web_development", label: "Web development" },
  { value: "mobile_apps", label: "Mobile apps" },
  { value: "ui_ux_design", label: "UI/UX design" },
  { value: "data_ai", label: "Data & AI" },
  { value: "devops_cloud", label: "DevOps & cloud" },
  { value: "writing_marketing", label: "Writing & marketing" },
];

export function categoryLabel(category: Category | string): string {
  return CATEGORIES.find((item) => item.value === category)?.label ?? statusLabel(category);
}

const STATUS_LABELS: Record<string, string> = {
  in_progress: "In progress",
  submitted: "Submitted",
  negotiating: "Negotiating",
  superseded: "Superseded",
};

/** Human label for any status or snake_case enum value. */
export function statusLabel(status: string | null | undefined): string {
  if (!status) return "—";
  if (STATUS_LABELS[status]) return STATUS_LABELS[status];
  const words = status.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function initials(name: string | null | undefined): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}
