import type { ReactNode } from "react";
import { SkeletonPanel } from "./shared";

/** Mirrors the dashboard grid, so nothing jumps when the numbers arrive. */
export function DashboardSkeleton({ header }: { header?: ReactNode }) {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading dashboard">
      {header ?? <SkeletonPanel className="h-16 max-w-md" />}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="@container min-w-0 space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:gap-4 @min-[44rem]:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <SkeletonPanel key={i} className="h-36" />
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-1">
              <SkeletonPanel className="h-36" />
              <SkeletonPanel className="h-36" />
            </div>
            <SkeletonPanel className="h-[21.5rem]" lines={0} />
          </div>
          <SkeletonPanel className="h-80" lines={5} />
        </div>
        <div className="grid content-start gap-5 md:grid-cols-2 xl:grid-cols-1">
          <SkeletonPanel className="h-72" lines={5} />
          <SkeletonPanel className="h-72" lines={5} />
        </div>
      </div>
    </div>
  );
}
