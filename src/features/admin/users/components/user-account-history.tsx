import { AlertTriangle, ArrowLeftRight, Ban, CircleCheck, Flag, PowerOff, UserPlus, type LucideIcon } from "lucide-react";

import { AdminCard } from "../../components/primitives";
import { roleLabel, utcDateTime } from "../format";
import type { HistoryItem, HistoryKind, UserDetail } from "../types";
import { WARNING_LABEL, type WarningCategory } from "../types";
import type { AdminRole } from "../../roles";
import { isAdminRole } from "../../roles";

const ICON: Record<HistoryKind | "created", LucideIcon> = { created: UserPlus, suspended: Ban, restored: CircleCheck, reactivated: CircleCheck, deactivated: PowerOff, warned: AlertTriangle, role_changed: ArrowLeftRight };

function roleOf(value: unknown): string {
  return isAdminRole(value) ? roleLabel(value as AdminRole) : "Regular member";
}

function describe(item: HistoryItem): string {
  switch (item.kind) {
    case "suspended": {
      const days = Number(item.metadata.days);
      return `Suspended${Number.isFinite(days) ? ` for ${days === 1 ? "1 day" : `${days} days`}` : ""}`;
    }
    case "restored":
      return "Suspension lifted";
    case "reactivated":
      return "Account reactivated";
    case "deactivated":
      return "Account deactivated";
    case "warned":
      return `Warning: ${item.category && item.category in WARNING_LABEL ? WARNING_LABEL[item.category as WarningCategory] : "other"}`;
    case "role_changed":
      return `Role changed from ${roleOf(item.metadata.from)} to ${roleOf(item.metadata.to)}`;
  }
}

/**
 * Only events that were really recorded: the account's creation, and every administrative action on it (warnings,
 * suspensions, restorations, deactivations, role changes) with who did it and why. SONORA does not keep a log of ordinary
 * profile edits, so none is shown (only the time of the last change appears in "Profile information").
 */
export function UserAccountHistory({ detail, items }: { detail: UserDetail; items: readonly HistoryItem[] }) {
  return (
    <AdminCard title="Account history">
      <ol className="relative space-y-4 border-l border-[var(--cr-line-strong)] pl-5">
        {items.map((item) => {
          const Icon = ICON[item.kind];
          return (
            <li key={item.id} className="relative">
              <span className="absolute top-0.5 -left-[1.9rem] grid size-6 place-items-center rounded-full border border-[var(--cr-line-strong)] bg-[var(--cr-surface)] text-[var(--cr-accent-text)]" aria-hidden="true">
                <Icon className="size-3.5" />
              </span>
              <p className="text-sm font-medium">{describe(item)}</p>
              {item.reason ? <p className="mt-0.5 text-sm text-[var(--cr-muted)]">“{item.reason}”</p> : null}
              <p className="mt-1 text-xs text-[var(--cr-faint)]">
                <time dateTime={item.at}>{utcDateTime(item.at)}</time>
                {item.actorName ? ` · by ${item.actorName}${item.actorRole ? ` (${roleLabel(item.actorRole)})` : ""}` : " · by an administrator who has since left"}
              </p>
            </li>
          );
        })}
        <li className="relative">
          <span className="absolute top-0.5 -left-[1.9rem] grid size-6 place-items-center rounded-full border border-[var(--cr-line-strong)] bg-[var(--cr-surface)] text-[var(--cr-accent-text)]" aria-hidden="true">
            <UserPlus className="size-3.5" />
          </span>
          <p className="text-sm font-medium">Account created</p>
          <p className="mt-1 text-xs text-[var(--cr-faint)]">
            <time dateTime={detail.createdAt}>{utcDateTime(detail.createdAt)}</time>
          </p>
        </li>
      </ol>
      {items.length === 0 ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-[var(--cr-muted)]">
          <Flag className="size-4 shrink-0" aria-hidden="true" /> No warnings, restrictions or role changes have been recorded.
        </p>
      ) : null}
    </AdminCard>
  );
}
