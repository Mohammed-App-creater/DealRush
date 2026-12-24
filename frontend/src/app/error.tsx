"use client";

import { RotateCw, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;

  return (
    <main id="main" className="grid min-h-dvh place-items-center px-4 py-12">
      <div role="alert" className="panel w-full max-w-md p-8 text-center">
        <span aria-hidden className="mx-auto grid size-14 place-items-center rounded-2xl bg-danger-soft text-destructive">
          <TriangleAlert className="size-6" />
        </span>
        <h1 className="mt-5 text-2xl font-extrabold tracking-tight text-foreground">Something broke on our side</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Nothing you entered was lost on the server. Try again, and if it keeps happening, come back in a few minutes.
        </p>
        {digest ? <p className="mt-3 font-mono text-xs text-muted-foreground">Reference: {digest}</p> : null}
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Button variant="gradient" onClick={() => retry()}>
            <RotateCw aria-hidden />
            Try again
          </Button>
          <Button asChild variant="outline">
            <Link href="/">Go to the home page</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
