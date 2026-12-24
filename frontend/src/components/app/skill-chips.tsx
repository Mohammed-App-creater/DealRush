import type { Skill } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface SkillChipsProps {
  skills: Pick<Skill, "id" | "name">[];
  /** Show at most this many, then "+N". */
  max?: number;
  className?: string;
}

export function SkillChips({ skills, max, className }: SkillChipsProps) {
  if (skills.length === 0) return null;
  const shown = max ? skills.slice(0, max) : skills;
  const hidden = skills.length - shown.length;
  return (
    <ul aria-label="Skills" className={cn("flex flex-wrap gap-1.5", className)}>
      {shown.map((skill) => (
        <li key={skill.id} className="rounded-full bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground">
          {skill.name}
        </li>
      ))}
      {hidden > 0 ? (
        <li className="rounded-full border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground">
          +{hidden}<span className="sr-only"> more</span>
        </li>
      ) : null}
    </ul>
  );
}
