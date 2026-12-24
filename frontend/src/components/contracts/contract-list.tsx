"use client";

import { useState } from "react";
import Link from "next/link";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CalendarClock, ChevronRight, FileSignature } from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { StatusBadge } from "@/components/app/status-badge";
import { UserAvatar } from "@/components/app/user-avatar";
import { FilterTabs, RowsSkeleton } from "@/components/dashboard/shared";
import { api, withQuery } from "@/lib/api";
import { useMe } from "@/lib/auth";
import { date, money } from "@/lib/format";
import type { Contract, ContractStatus, Page } from "@/lib/types";
import { contractKeys, contractProgress, MilestoneBar } from "./contract-shared";

const PAGE_SIZE = 12;
type Filter = "all" | ContractStatus;
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "submitted", label: "Submitted" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

function Row({ contract, myId }: { contract: Contract; myId: string | undefined }) {
  const iAmClient = contract.client.id === myId;
  const iAmFreelancer = contract.freelancer.id === myId;
  const them = iAmClient ? contract.freelancer : contract.client;
  const progress = contractProgress(contract);
  return (
    <li>
      <Link href={`/contracts/${contract.id}`} className="panel group flex flex-col gap-4 p-4 transition-shadow hover:shadow-lift motion-reduce:transition-none sm:flex-row sm:items-center sm:p-5">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <UserAvatar user={them} size="md" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-foreground">{contract.project.title}</span>
              <StatusBadge status={contract.status} />
            </div>
            <p className="text-sm text-muted-foreground">
              {iAmClient ? `Freelancer: ${them.display_name}` : iAmFreelancer ? `Client: ${them.display_name}` : `${contract.client.display_name} and ${contract.freelancer.display_name}`}
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
              <CalendarClock className="size-3.5" aria-hidden="true" />
              {contract.completed_at ? `Completed ${date(contract.completed_at)}` : `Due ${date(contract.deadline)}`}
            </p>
          </div>
        </div>
        <div className="sm:w-52">
          <MilestoneBar contract={contract} />
          <p className="mt-1.5 text-xs text-muted-foreground">
            {progress.approved} of {progress.total} milestones approved
            {progress.submitted ? `, ${progress.submitted} in review` : ""}
          </p>
        </div>
        <div className="flex items-center justify-between gap-3 sm:w-36 sm:justify-end">
          <div className="sm:text-right">
            <p className="text-xs text-muted-foreground">Agreed price</p>
            <p className="text-lg font-bold tabular-nums text-foreground">{money(contract.agreed_price)}</p>
          </div>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
        </div>
      </Link>
    </li>
  );
}

export function ContractList() {
  const me = useMe();
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: contractKeys.list(filter, page),
    queryFn: () => api.get<Page<Contract>>(withQuery("/contracts", { status: filter === "all" ? undefined : filter, page, page_size: PAGE_SIZE })),
    placeholderData: keepPreviousData,
  });

  return (
    <div className="space-y-5">
      <PageHeader title="Contracts" description="Agreed deals, their milestones and where the work stands. Payment is not processed in DealRush." />
      <FilterTabs
        label="Filter by status"
        value={filter}
        options={FILTERS}
        onChange={(value) => {
          setFilter(value);
          setPage(1);
        }}
      />
      {query.isPending ? (
        <RowsSkeleton rows={4} className="[&>*]:h-28" />
      ) : query.isError ? (
        <div className="panel">
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        </div>
      ) : query.data.items.length === 0 ? (
        <div className="panel">
          <EmptyState
            icon={FileSignature}
            title={filter === "all" ? "No contracts yet" : `No ${filter} contracts`}
            description={filter === "all" ? "A contract is created when both sides accept a final offer in a negotiation room." : "Try another status."}
          />
        </div>
      ) : (
        <>
          <ul className="space-y-3" aria-busy={query.isFetching || undefined}>
            {query.data.items.map((contract) => (
              <Row key={contract.id} contract={contract} myId={me.data?.id} />
            ))}
          </ul>
          <Pagination page={page} pageSize={PAGE_SIZE} total={query.data.total} onChange={setPage} />
        </>
      )}
    </div>
  );
}
