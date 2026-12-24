import { Info, ShieldAlert, TriangleAlert } from "lucide-react";
import type { AuditLog } from "@/lib/types";
import { cn } from "@/lib/utils";

const STYLE = {
  info: { Icon: Info, label: "Info", className: "bg-slate-100 text-slate-700" },
  warning: { Icon: TriangleAlert, label: "Warning", className: "bg-amber-50 text-amber-900" },
  critical: { Icon: ShieldAlert, label: "Critical", className: "bg-rose-50 text-rose-800" },
} as const;

/** Severity as icon plus word, never colour alone. */
export function SeverityBadge({ severity }: { severity: AuditLog["severity"] }) {
  const { Icon, label, className } = STYLE[severity] ?? STYLE.info;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium", className)}>
      <Icon className="size-3" aria-hidden="true" />
      {label}
    </span>
  );
}
