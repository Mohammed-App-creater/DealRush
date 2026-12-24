import type { Contract } from "@/lib/types";
import { cn } from "@/lib/utils";

export const contractKeys = {
  all: ["contracts"] as const,
  list: (status: string, page: number) => ["contracts", "list", status, page] as const,
  detail: (id: string) => ["contracts", "detail", id] as const,
};

export function contractProgress(contract: Pick<Contract, "milestones" | "agreed_price">) {
  const total = contract.milestones.length;
  const approved = contract.milestones.filter((m) => m.status === "approved");
  const submitted = contract.milestones.filter((m) => m.status === "submitted");
  const approvedAmount = approved.reduce((sum, m) => sum + m.amount, 0);
  const percent = total === 0 ? 0 : Math.round((approved.length / total) * 100);
  return { total, approved: approved.length, submitted: submitted.length, approvedAmount, percent };
}

/** Whole days from now until the date; negative when it has passed. */
export function daysUntil(iso: string, now: number): number {
  return Math.ceil((new Date(iso).getTime() - now) / 86_400_000);
}

/** Segmented bar: one segment per milestone, filled when approved, striped when waiting for review. */
export function MilestoneBar({ contract, className }: { contract: Pick<Contract, "milestones">; className?: string }) {
  const sorted = contract.milestones.slice().sort((a, b) => a.position - b.position);
  const approved = sorted.filter((m) => m.status === "approved").length;
  const submitted = sorted.filter((m) => m.status === "submitted").length;
  return (
    <div
      className={cn("flex gap-0.5", className)}
      role="img"
      aria-label={`${approved} of ${sorted.length} milestones approved${submitted ? `, ${submitted} waiting for review` : ""}`}
    >
      {sorted.map((milestone) => (
        <span
          key={milestone.id}
          className={cn(
            "h-2 flex-1 first:rounded-l-full last:rounded-r-full",
            milestone.status === "approved" ? "bg-primary" : milestone.status === "submitted" ? "bg-[repeating-linear-gradient(135deg,#8b85ee_0_4px,#c9c5f8_4px_8px)]" : "bg-[#dcdaf0]",
          )}
        />
      ))}
    </div>
  );
}
