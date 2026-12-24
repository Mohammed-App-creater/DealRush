"use client";

import { ArrowRight, ChevronDown, LogOut, Menu, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { errorMessage } from "@/lib/api";
import { useLogout, useMe } from "@/lib/auth";
import { statusLabel } from "@/lib/format";
import type { Me, Role } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Logo, LogoMark } from "./logo";
import { activeHref, homeFor, NAV, type NavItem } from "./nav";
import { UserAvatar } from "./user-avatar";

const SUBLINE: Record<Role, string> = {
  client: "Here is where your deals stand.",
  freelancer: "Find a project and put your offer on the table.",
  admin: "Keeping the marketplace fair and safe.",
};

function greeting(hour: number): string {
  if (hour < 5) return "Good evening";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function NavList({ items, pathname, onNavigate }: { items: NavItem[]; pathname: string; onNavigate?: () => void }) {
  const active = activeHref(items, pathname);
  return (
    <ul className="flex flex-col gap-1">
      {items.map((item) => {
        const current = item.href === active;
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={current ? "page" : undefined}
              className={cn(
                "relative flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors",
                current
                  ? "bg-secondary font-semibold text-primary after:absolute after:inset-y-2 after:right-0 after:w-1 after:rounded-full after:bg-primary"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <item.icon aria-hidden className="size-[1.125rem] shrink-0" />
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function SidebarPromo({ role, onNavigate }: { role: Role; onNavigate?: () => void }) {
  if (role === "admin") return null;
  const copy =
    role === "client"
      ? { title: "Have work to hand off?", body: "Publish a project and let freelancers compete with real offers.", href: "/projects/new", cta: "Post a project" }
      : { title: "New work is posted daily", body: "Send a proposal, then settle price and delivery in the negotiation room.", href: "/projects", cta: "Browse projects" };
  return (
    <div className="rounded-2xl bg-secondary p-4 text-center">
      <p className="text-sm font-bold text-foreground">{copy.title}</p>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{copy.body}</p>
      <Button asChild variant="gradient" size="sm" className="mt-3 w-full">
        <Link href={copy.href} onClick={onNavigate}>
          {copy.cta}
          <ArrowRight aria-hidden />
        </Link>
      </Button>
    </div>
  );
}

function UserMenu({ me }: { me: Me }) {
  const logout = useLogout();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex h-10 items-center gap-2 rounded-full pl-1 pr-2 transition-colors hover:bg-muted"
          aria-label={`Account menu for ${me.display_name}`}
        >
          <UserAvatar user={me} size="sm" />
          <ChevronDown aria-hidden className="size-4 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span className="truncate text-sm font-semibold text-foreground">{me.display_name}</span>
          <span className="truncate text-xs font-normal text-muted-foreground">{me.email}</span>
          {me.role ? <span className="mt-1 text-xs font-medium text-primary">{statusLabel(me.role)} account</span> : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/profile">
            <UserRound aria-hidden />
            Profile and sessions
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={logout.isPending}
          onSelect={(event) => {
            event.preventDefault();
            logout.mutate(undefined, { onError: (error) => toast.error(errorMessage(error, "We could not sign you out. Try again.")) });
          }}
        >
          <LogOut aria-hidden />
          {logout.isPending ? "Signing out…" : "Sign out"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The signed-in frame: sidebar with role-based navigation, top bar with greeting,
 * notification bell and account menu, and a sheet for navigation on small screens.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { data: me } = useMe();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  // The hour depends on the viewer's clock, so it is read after mount to keep server and client markup equal.
  const [hour, setHour] = useState<number | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-off read of the local clock
    setHour(new Date().getHours());
  }, []);

  const role = me?.role ?? null;
  const items = role ? NAV[role] : [];
  const home = homeFor(role);
  const firstName = me?.display_name.trim().split(/\s+/)[0] ?? "";

  return (
    <div className="min-h-dvh bg-background">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:shadow-lift"
      >
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-border bg-sidebar lg:flex">
        <div className="flex h-16 shrink-0 items-center px-5">
          <Logo href={home} />
        </div>
        <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 py-3">
          <NavList items={items} pathname={pathname} />
        </nav>
        {role ? (
          <div className="p-3">
            <SidebarPromo role={role} />
          </div>
        ) : null}
      </aside>

      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-border bg-card/95 px-4 backdrop-blur sm:px-6 lg:px-8">
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation">
                <Menu aria-hidden className="size-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="flex w-72 flex-col gap-0 p-0">
              <SheetHeader className="h-16 justify-center border-b border-border px-5">
                <SheetTitle className="flex items-center gap-2.5">
                  <LogoMark />
                  <span className="text-lg font-extrabold tracking-tight">
                    Deal<span className="text-primary">Rush</span>
                  </span>
                </SheetTitle>
                <SheetDescription className="sr-only">Main navigation</SheetDescription>
              </SheetHeader>
              <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 py-3">
                <NavList items={items} pathname={pathname} onNavigate={() => setMobileOpen(false)} />
              </nav>
              {role ? (
                <div className="p-3">
                  <SidebarPromo role={role} onNavigate={() => setMobileOpen(false)} />
                </div>
              ) : null}
            </SheetContent>
          </Sheet>

          <Link href={home} className="rounded-lg lg:hidden" aria-label="DealRush home">
            <LogoMark />
          </Link>

          <div className="hidden min-w-0 flex-1 items-center gap-3 sm:flex">
            <UserAvatar user={me} size="md" className="hidden lg:flex" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">
                {hour === null ? "Welcome" : greeting(hour)}
                {firstName ? (
                  <>
                    , <span className="text-primary">{me?.display_name}</span>
                  </>
                ) : null}
              </p>
              {role ? <p className="truncate text-xs text-muted-foreground">{SUBLINE[role]}</p> : null}
            </div>
          </div>

          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <NotificationBell />
            {me ? <UserMenu me={me} /> : null}
          </div>
        </header>

        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1400px] px-4 py-6 outline-none sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
