import Link from "next/link";
import { Activity as ActivityIcon } from "lucide-react";
import { relativeTime } from "@/lib/format";
import type { Activity } from "@/lib/types";
import { safeLink } from "./shared";

export function ActivityFeed({ items }: { items: Activity[] }) {
  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-6 text-center">
        <span className="flex size-10 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
          <ActivityIcon className="size-4" aria-hidden="true" />
        </span>
        <p className="text-sm text-muted-foreground">Activity on your projects and deals shows up here.</p>
      </div>
    );
  }
  return (
    <ol className="space-y-0">
      {items.map((item, index) => {
        const href = safeLink(item.link);
        return (
        <li key={item.id} className="relative flex gap-3 pb-4 last:pb-0">
          {index < items.length - 1 ? <span className="absolute left-[4px] top-3.5 h-full w-px bg-border" aria-hidden="true" /> : null}
          <span className="relative mt-1.5 size-[9px] shrink-0 rounded-full bg-indigo-500 ring-4 ring-card" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            {href ? (
              <Link href={href} className="rounded text-sm text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-indigo-500">
                {item.text}
              </Link>
            ) : (
              <p className="text-sm text-foreground">{item.text}</p>
            )}
            <p className="text-xs text-muted-foreground">
              <time dateTime={item.created_at}>{relativeTime(item.created_at)}</time>
            </p>
          </div>
        </li>
        );
      })}
    </ol>
  );
}
