import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";

import { getAuthUser, type AuthUser } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import { ADMIN_HOME, decideAdminAccess, type AdminVisitor } from "./access";
import { isAdminRole, type AdminRole, type Permission } from "./roles";

/**
 * Who is at the Control Room's door, asked of the server and the database for
 * THIS request: the auth server confirms the session, and the database says the
 * role. Nothing the browser claims is used.
 */
export const getAdminVisitor = cache(async (): Promise<{ visitor: AdminVisitor; user: AuthUser | null }> => {
  const user = await getAuthUser();
  if (!user) return { visitor: { kind: "signed_out" }, user: null };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_my_role");
  // An error (the functions are not there, or the database is away) never lets anyone in.
  if (error) return { visitor: { kind: "not_set_up" }, user };
  return { visitor: isAdminRole(data) ? { kind: "admin", role: data } : { kind: "not_admin" }, user };
});

export interface Admin {
  readonly user: AuthUser;
  readonly role: AdminRole;
  readonly name: string;
  readonly avatarUrl: string | null;
}

/**
 * For every admin page and action. Layouts are not run again when you move
 * between pages, so each page asks for itself (the answer is cached for the
 * request).
 */
export async function requireAdmin(permission: Permission, pathname: string = ADMIN_HOME): Promise<{ user: AuthUser; role: AdminRole }> {
  const { visitor, user } = await getAdminVisitor();
  const decision = decideAdminAccess(visitor, permission, pathname);
  if (!decision.allow) redirect(decision.to);
  return { user: user!, role: (visitor as { role: AdminRole }).role };
}
