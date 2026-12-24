import { Skeleton } from "@/components/ui/skeleton";

/** Stand-in for AppShell while the session is being checked. */
export function ShellSkeleton() {
  return (
    <div className="min-h-dvh bg-background" role="status" aria-busy="true">
      <span className="sr-only">Loading your workspace…</span>
      <div className="fixed inset-y-0 left-0 hidden w-60 flex-col gap-3 border-r border-border bg-sidebar p-4 lg:flex">
        <Skeleton className="h-8 w-32" />
        <div className="mt-6 flex flex-col gap-2">
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-9 w-full" />
          ))}
        </div>
      </div>
      <div className="lg:pl-60">
        <div className="flex h-16 items-center justify-between border-b border-border bg-card px-4 sm:px-6 lg:px-8">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="size-9 rounded-full" />
        </div>
        <div className="mx-auto grid max-w-[1400px] gap-4 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Skeleton className="h-9 w-64" />
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-28 rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-72 rounded-2xl" />
        </div>
      </div>
    </div>
  );
}
