import type { AdminRole } from "../../roles";
import { AdminBadge } from "../../components/primitives";
import { roleLabel, utcDate } from "../format";
import type { AccountState } from "../types";

/** Active, Suspended (with its end date when asked), Deactivated. The word is always there: colour is never the only signal. */
export function UserStatusBadge({ state, until, withDate = false }: { state: AccountState; until?: string | null; withDate?: boolean }) {
  if (state === "active") return <AdminBadge tone="ok">Active</AdminBadge>;
  if (state === "suspended") return <AdminBadge tone="warn">{withDate && until ? `Suspended until ${utcDate(until)}` : "Suspended"}</AdminBadge>;
  return <AdminBadge tone="bad">Deactivated</AdminBadge>;
}

export function UserRoleBadge({ role }: { role: AdminRole | null }) {
  return <AdminBadge tone={role ? "accent" : "neutral"}>{roleLabel(role)}</AdminBadge>;
}
