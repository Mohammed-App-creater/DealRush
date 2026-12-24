"use client";

import { ArrowRight, Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Logo, LogoMark } from "@/components/app/logo";
import { homeFor } from "@/components/app/nav";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/lib/auth";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/projects", label: "Browse projects" },
  { href: "/freelancers", label: "Find freelancers" },
  { href: "/#how-it-works", label: "How it works" },
];

export function PublicHeader() {
  const { data: me, isPending } = useMe();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const account = isPending ? (
    <Skeleton className="h-10 w-36" />
  ) : me ? (
    <Button asChild variant="gradient">
      <Link href={homeFor(me.role)}>
        {me.role ? "Open dashboard" : "Finish setup"}
        <ArrowRight aria-hidden />
      </Link>
    </Button>
  ) : (
    <>
      <Button asChild variant="ghost">
        <Link href="/login">Log in</Link>
      </Button>
      <Button asChild variant="gradient">
        <Link href="/register">Get started</Link>
      </Button>
    </>
  );

  return (
    <header className="sticky top-0 z-30 border-b border-border/70 bg-background/85 backdrop-blur">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:shadow-lift"
      >
        Skip to content
      </a>
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center gap-3 px-4 sm:px-6 lg:gap-6 lg:px-8">
        <Logo />
        <nav aria-label="Main" className="hidden flex-1 md:block">
          <ul className="flex items-center gap-1">
            {LINKS.map((link) => {
              const current = pathname === link.href || pathname.startsWith(`${link.href}/`);
              return (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    aria-current={current ? "page" : undefined}
                    className={cn(
                      "whitespace-nowrap rounded-lg px-2.5 py-2 text-sm font-medium transition-colors lg:px-3 hover:bg-card hover:text-foreground",
                      current ? "bg-card text-primary" : "text-muted-foreground",
                    )}
                  >
                    {link.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="ml-auto hidden items-center gap-2 md:flex">{account}</div>

        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" className="ml-auto md:hidden" aria-label="Open menu">
              <Menu aria-hidden className="size-5" />
            </Button>
          </SheetTrigger>
          <SheetContent side="right" className="flex w-72 flex-col gap-0 p-0">
            <SheetHeader className="h-16 justify-center border-b border-border px-5">
              <SheetTitle className="flex items-center gap-2.5">
                <LogoMark />
                <span className="text-lg font-extrabold tracking-tight">
                  Deal<span className="text-primary">Rush</span>
                </span>
              </SheetTitle>
              <SheetDescription className="sr-only">Site menu</SheetDescription>
            </SheetHeader>
            <nav aria-label="Main" className="flex-1 px-3 py-3">
              <ul className="flex flex-col gap-1">
                {LINKS.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      onClick={() => setOpen(false)}
                      className="flex h-11 items-center rounded-lg px-3 text-sm font-medium text-foreground hover:bg-muted"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            <div className="flex flex-col gap-2 border-t border-border p-4 [&>*]:w-full" onClick={() => setOpen(false)}>
              {account}
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </header>
  );
}
