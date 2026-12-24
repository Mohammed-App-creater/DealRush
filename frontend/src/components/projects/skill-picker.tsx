"use client";

import { Check, Search } from "lucide-react";
import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useSkills } from "@/lib/queries";
import type { Skill } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface SkillPickerProps {
  /** Selected values: skill ids, or slugs when `by="slug"`. */
  value: string[];
  onChange: (value: string[]) => void;
  by?: "id" | "slug";
  max?: number;
  /** id of the element that labels the group. */
  labelledBy?: string;
  invalid?: boolean;
  /** A shorter list for narrow places such as a filter column. Forms show more rows so selected skills stay in view. */
  compact?: boolean;
}

/** Toggle chips over the skill catalogue, with a filter box once the list is long. */
export function SkillPicker({ value, onChange, by = "id", max, labelledBy, invalid, compact = false }: SkillPickerProps) {
  const { data: skills, isPending, isError, refetch } = useSkills();
  const [filter, setFilter] = useState("");
  const filterId = useId();

  if (isPending) {
    return (
      <div className="flex flex-wrap gap-2" role="status" aria-busy="true">
        <span className="sr-only">Loading skills…</span>
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={index} className="h-8 w-20 rounded-full" />
        ))}
      </div>
    );
  }
  if (isError) {
    return (
      <p className="text-sm text-destructive" role="alert">
        Skills could not be loaded.{" "}
        <button type="button" className="font-semibold underline underline-offset-2" onClick={() => void refetch()}>
          Try again
        </button>
      </p>
    );
  }

  const keyOf = (skill: Skill) => (by === "slug" ? skill.slug : skill.id);
  const selected = new Set(value);
  const atMax = max !== undefined && selected.size >= max;
  const needle = filter.trim().toLowerCase();
  const visible = needle ? skills.filter((skill) => skill.name.toLowerCase().includes(needle) || selected.has(keyOf(skill))) : skills;

  function toggle(skill: Skill) {
    const key = keyOf(skill);
    if (selected.has(key)) onChange(value.filter((item) => item !== key));
    else if (!atMax) onChange([...value, key]);
  }

  return (
    <div className={cn("rounded-xl border bg-card p-3", invalid ? "border-destructive" : "border-input")}>
      {skills.length > 12 ? (
        <div className="relative mb-3">
          <label htmlFor={filterId} className="sr-only">Filter skills</label>
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input id={filterId} value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Filter skills" className="h-9 pl-9" />
        </div>
      ) : null}
      <div role="group" aria-labelledby={labelledBy} className={cn("flex flex-wrap gap-2 overflow-y-auto p-0.5", compact ? "max-h-44" : "max-h-80")}>
        {visible.length === 0 ? <p className="py-2 text-sm text-muted-foreground">No skill matches “{filter}”.</p> : null}
        {visible.map((skill) => {
          const on = selected.has(keyOf(skill));
          return (
            <button
              key={skill.id}
              type="button"
              aria-pressed={on}
              disabled={!on && atMax}
              onClick={() => toggle(skill)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                on ? "border-primary bg-primary text-white" : "border-border bg-card text-foreground hover:border-primary hover:text-primary",
              )}
            >
              {on ? <Check aria-hidden className="size-3.5" /> : null}
              {skill.name}
            </button>
          );
        })}
      </div>
      {max !== undefined ? (
        <p className="tabular mt-2 text-xs text-muted-foreground" aria-live="polite">
          {selected.size} selected · up to {max}
        </p>
      ) : null}
    </div>
  );
}
