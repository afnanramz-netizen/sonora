import type { AdminVisitor } from "../access";
import { can, type Permission } from "../roles";
import { fail } from "@/lib/utils/result";
import type { ActionFailure } from "@/types/result";

/** The same rule for every user-management action: a person whose role does not include it never even reaches the database. */
export function refuseAction(visitor: AdminVisitor, permission: Permission): ActionFailure | null {
  if (visitor.kind === "signed_out") return fail("unauthenticated", "You are signed out. Sign in again.");
  if (visitor.kind !== "admin") return fail("forbidden", "This account is not an administrator.");
  if (!can(visitor.role, permission)) return fail("forbidden", "Your role does not include this.");
  return null;
}
