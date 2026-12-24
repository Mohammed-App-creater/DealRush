"use client";

import { useMe } from "@/lib/auth";
import { AdminUsers } from "./admin-users";

export function AdminUsersPage() {
  const me = useMe();
  // The admin layout has already checked the role; this only supplies the id for the "not yourself" rule.
  return me.data ? <AdminUsers myId={me.data.id} /> : null;
}
