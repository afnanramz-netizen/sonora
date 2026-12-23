/**
 * Where a visitor to the Control Room belongs, decided from facts the server
 * established. Pure, so every case is tested; guard.ts gathers the facts.
 */
import { safeNextPath } from "@/lib/auth/redirect";
import { routedPath } from "@/lib/auth/routes";

import { can, type AdminRole, type Permission } from "./roles";

export const ADMIN_HOME = "/admin/dashboard";
export const ADMIN_LOGIN = "/admin/login";

export type AdminVisitor =
  | { readonly kind: "signed_out" }
  | { readonly kind: "not_admin" }
  /** Signed in, but the database has no admin functions yet (migration 24 not run). */
  | { readonly kind: "not_set_up" }
  | { readonly kind: "admin"; readonly role: AdminRole };

export type AdminDecision = { readonly allow: true } | { readonly allow: false; readonly to: string };

/** Is this address the Control Room, however it is spelled ("/%61dmin/users" is)? */
export function isAdminPath(pathname: string): boolean {
  const routed = routedPath(pathname);
  return routed === "/admin" || routed.startsWith("/admin/");
}

/** A "take me back to" value that stays inside the Control Room (and is returned in its plain spelling). */
export function safeAdminNext(raw: unknown): string {
  const path = safeNextPath(raw, ADMIN_HOME);
  const pathname = path.split(/[?#]/)[0]!;
  const routed = routedPath(pathname);
  return isAdminPath(routed) && routed !== ADMIN_LOGIN && routed !== "/admin" ? `${routed}${path.slice(pathname.length)}` : ADMIN_HOME;
}

export function adminLoginUrl(destination: string): string {
  const next = safeAdminNext(destination);
  return next === ADMIN_HOME ? ADMIN_LOGIN : `${ADMIN_LOGIN}?next=${encodeURIComponent(next)}`;
}

export function decideAdminAccess(visitor: AdminVisitor, permission: Permission, pathname: string): AdminDecision {
  if (visitor.kind === "signed_out") return { allow: false, to: adminLoginUrl(pathname) };
  // A normal member gets no further than the sign-in page, which says why. (Sending them back to SONORA left an owner
  // with two accounts looking for a Control Room that never appeared.)
  if (visitor.kind === "not_admin") return { allow: false, to: adminLoginUrl(pathname) };
  if (visitor.kind === "not_set_up") return { allow: false, to: ADMIN_LOGIN };
  if (!can(visitor.role, permission)) return { allow: false, to: ADMIN_HOME };
  return { allow: true };
}
