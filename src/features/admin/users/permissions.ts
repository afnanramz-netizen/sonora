/**
 * Who may do what to whom, for user management. The database enforces exactly these rules inside its own functions
 * (migration 26); this file lets the screens show only what will work, and a test runs both against each other for
 * every pair of roles. Hiding a button is tidiness; the database is the lock.
 */
import { can, type AdminRole } from "../roles";

export const ASSIGNABLE_ROLES = ["super_admin", "admin", "moderator", "content_manager", "support"] as const satisfies readonly AdminRole[];

const RANK: Record<AdminRole, number> = { super_admin: 5, admin: 4, moderator: 3, content_manager: 2, support: 1 };
/** A regular member has rank 0. */
export const rankOf = (role: AdminRole | null | undefined): number => (role ? RANK[role] : 0);

/**
 * May this administrator act on that person at all? Not on yourself; only on someone of LOWER rank; a super admin
 * may also act on another super admin.
 */
export function mayActOn(actor: AdminRole, target: AdminRole | null, isSelf: boolean): boolean {
  if (isSelf) return false;
  return rankOf(actor) > rankOf(target) || (actor === "super_admin" && target === "super_admin");
}

/** Why a role change cannot be made, or null. (The last-active-super-admin rule needs the database, which has the numbers.) */
export function roleChangeProblem(actor: AdminRole, current: AdminRole | null, next: AdminRole | null, isSelf: boolean): string | null {
  if (!can(actor, "users.roles")) return "Your role cannot change roles.";
  if (isSelf) return "Nobody changes their own role.";
  if (current === next) return "That is already their role.";
  if (actor === "admin" && (current === "super_admin" || current === "admin" || next === "super_admin" || next === "admin")) {
    return "Only a super admin can give or take the admin and super admin roles.";
  }
  return null;
}

export type UserAction = "suspend" | "restore" | "deactivate" | "reactivate" | "warn" | "role";

export interface UserActionTarget {
  readonly role: AdminRole | null;
  readonly state: "active" | "suspended" | "deactivated";
  readonly isSelf: boolean;
}

/** The actions that make sense for this person, for this administrator. */
export function availableActions(actor: AdminRole, target: UserActionTarget): UserAction[] {
  const out: UserAction[] = [];
  const reach = mayActOn(actor, target.role, target.isSelf);
  if (reach && can(actor, "users.warn")) out.push("warn");
  if (reach && can(actor, "users.suspend") && target.state !== "deactivated") out.push("suspend");
  if (reach && can(actor, "users.suspend") && target.state === "suspended") out.push("restore");
  if (reach && can(actor, "users.deactivate") && target.state !== "deactivated") out.push("deactivate");
  if (reach && can(actor, "users.deactivate") && target.state === "deactivated") out.push("reactivate");
  // Changing a role is not the same as acting on a person: an admin may only move people among the three lower roles.
  if (!target.isSelf && can(actor, "users.roles") && (actor === "super_admin" || (target.role !== "super_admin" && target.role !== "admin"))) out.push("role");
  return out;
}
