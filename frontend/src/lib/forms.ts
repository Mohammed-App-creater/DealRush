import type { FieldValues, Path, UseFormReturn } from "react-hook-form";
import { isApiError } from "./api";

/**
 * Copies a 422 response's `fields` onto the matching form fields.
 * Returns true when at least one field error was shown, so the caller can skip the toast.
 */
export function applyFieldErrors<T extends FieldValues>(form: UseFormReturn<T>, error: unknown): boolean {
  if (!isApiError(error) || !error.fields) return false;
  const known = Object.keys(form.getValues());
  let applied = false;
  for (const [field, message] of Object.entries(error.fields)) {
    // The API may report `body.title` or `skill_ids.0`; take the first segment we know.
    const name = field.split(".").find((part) => known.includes(part));
    if (!name) continue;
    form.setError(name as Path<T>, { type: "server", message });
    applied = true;
  }
  return applied;
}

/** Only same-site paths are followed after sign-in. */
export function safeNext(value: string | null | undefined, fallback = "/dashboard"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return fallback;
  return value;
}
