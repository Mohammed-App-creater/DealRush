import {
  Bell,
  BriefcaseBusiness,
  FileSignature,
  FileText,
  Flag,
  FolderKanban,
  LayoutDashboard,
  MessagesSquare,
  PlusCircle,
  ScrollText,
  Search,
  ShieldCheck,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { Role } from "@/lib/types";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

const shared: NavItem[] = [
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/profile", label: "Profile", icon: UserRound },
];

export const NAV: Record<Role, NavItem[]> = {
  client: [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/projects/mine", label: "My projects", icon: FolderKanban },
    { href: "/projects/new", label: "Post a project", icon: PlusCircle },
    { href: "/negotiations", label: "Negotiations", icon: MessagesSquare },
    { href: "/contracts", label: "Contracts", icon: FileSignature },
    { href: "/freelancers", label: "Find freelancers", icon: Users },
    { href: "/projects", label: "Marketplace", icon: Search },
    ...shared,
  ],
  freelancer: [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/projects", label: "Browse projects", icon: Search },
    { href: "/proposals", label: "My proposals", icon: FileText },
    { href: "/negotiations", label: "Negotiations", icon: MessagesSquare },
    { href: "/contracts", label: "Contracts", icon: FileSignature },
    ...shared,
  ],
  admin: [
    { href: "/admin", label: "Overview", icon: ShieldCheck },
    { href: "/admin/users", label: "Users", icon: Users },
    { href: "/admin/projects", label: "Projects", icon: BriefcaseBusiness },
    { href: "/admin/reports", label: "Reports", icon: Flag },
    { href: "/admin/audit-logs", label: "Security log", icon: ScrollText },
    { href: "/projects", label: "Marketplace", icon: Search },
    ...shared,
  ],
};

/** Where a signed-in person lands. */
export function homeFor(role: Role | null | undefined): string {
  if (role === "admin") return "/admin";
  if (!role) return "/onboarding";
  return "/dashboard";
}

/** Pages about one of the viewer's own projects: they sit under /projects/[id] but belong to "My projects". */
const OWN_PROJECT_PAGE = /^\/projects\/[^/]+\/(proposals|edit)(\/|$)/;

/** The nav item whose href is the longest prefix of the current path. */
export function activeHref(items: NavItem[], pathname: string): string | null {
  if (OWN_PROJECT_PAGE.test(pathname) && items.some((item) => item.href === "/projects/mine")) return "/projects/mine";
  let best: string | null = null;
  for (const item of items) {
    const matches = pathname === item.href || pathname.startsWith(`${item.href}/`);
    if (matches && (best === null || item.href.length > best.length)) best = item.href;
  }
  return best;
}
