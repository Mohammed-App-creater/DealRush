import { Compass } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/app/logo";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main id="main" className="grid min-h-dvh place-items-center px-4 py-12">
      <div className="panel w-full max-w-md p-8 text-center">
        <div className="flex justify-center">
          <Logo />
        </div>
        <span aria-hidden className="mx-auto mt-8 grid size-14 place-items-center rounded-2xl bg-secondary text-primary">
          <Compass className="size-6" />
        </span>
        <p className="mt-5 text-sm font-semibold text-primary">Error 404</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-foreground">This page is not on the table</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          The link may be old, or the project may have been closed or removed.
        </p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Button asChild variant="gradient">
            <Link href="/projects">Browse projects</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/">Go to the home page</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
