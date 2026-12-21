import type { AdminVisitor } from "../access";
import { can, type Permission } from "../roles";
import type { Loaded } from "./types";

/**
 * The same rule every Control Room action and page follows: the database decides again, but a person whose role does
 * not include something never even asks. Returns the refusal, or null when this person may go ahead.
 */
export function refuse(visitor: AdminVisitor, permission: Permission): Loaded<never> | null {
  if (visitor.kind === "signed_out") return { ok: false, reason: "You are signed out. Sign in again." };
  if (visitor.kind !== "admin") return { ok: false, reason: "This account is not an administrator." };
  if (!can(visitor.role, permission)) return { ok: false, reason: "Your role does not include this." };
  return null;
}
