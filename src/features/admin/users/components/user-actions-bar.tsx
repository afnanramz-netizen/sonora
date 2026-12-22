"use client";

import { AlertTriangle, Ban, CircleCheck, KeyRound, PowerOff, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { AdminButton } from "../../components/primitives";
import type { AdminRole } from "../../roles";
import { availableActions, type UserAction } from "../permissions";
import type { AccountState } from "../types";
import { AccountActionModal, type ActionKind } from "./account-action-modal";
import { RoleManagementModal } from "./role-management-modal";

const LABEL: Record<UserAction, string> = { warn: "Send warning", suspend: "Suspend", restore: "Restore", deactivate: "Deactivate", reactivate: "Reactivate", role: "Change role" };
const ICON = { warn: AlertTriangle, suspend: Ban, restore: CircleCheck, deactivate: PowerOff, reactivate: CircleCheck, role: KeyRound } as const;

/**
 * The buttons for what THIS administrator may do to THIS person (the list comes from the same rules the database enforces:
 * a button that would be refused is not drawn). Each opens a confirmation. When one succeeds the page reads the account
 * again, so the status, the history and the audit trail on screen are the database's, not a guess.
 */
export function UserActionsBar({ target, current, viewer }: { target: { id: string; name: string; role: AdminRole | null; state: AccountState; isSelf: boolean }; current: AdminRole | null; viewer: { name: string; role: AdminRole } }) {
  const router = useRouter();
  const [open, setOpen] = useState<ActionKind | "role" | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const actions = availableActions(viewer.role, { role: target.role, state: target.state, isSelf: target.isSelf });

  const finish = (message: string) => {
    setOpen(null);
    setDone(message);
    router.refresh();
  };

  return (
    <div>
      {actions.length === 0 ? (
        <p className="text-sm text-[var(--cr-muted)]">{target.isSelf ? "This is your own account: you cannot suspend, deactivate, warn or change the role of yourself." : "Your role has no actions for this account."}</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {actions.map((action) => {
            const Icon = ICON[action];
            return (
              <AdminButton key={action} tone={action === "deactivate" || action === "suspend" ? "danger" : "secondary"} data-size="sm" onClick={() => { setDone(null); setOpen(action); }}>
                <Icon className="size-4" aria-hidden="true" /> {LABEL[action]}
              </AdminButton>
            );
          })}
        </div>
      )}
      {done ? (
        <p role="status" className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-[rgb(95_207_154/0.4)] px-3 py-2 text-sm text-[var(--cr-ok)]">
          <span>{done} It is in the history below and in the audit log.</span>
          <button type="button" onClick={() => setDone(null)} aria-label="Dismiss" className="shrink-0">
            <X className="size-4" aria-hidden="true" />
          </button>
        </p>
      ) : null}
      {open && open !== "role" ? <AccountActionModal kind={open} target={{ id: target.id, name: target.name }} viewer={viewer} onClose={() => setOpen(null)} onDone={finish} /> : null}
      {open === "role" ? <RoleManagementModal target={{ id: target.id, name: target.name }} current={current} viewer={viewer} onClose={() => setOpen(null)} onDone={finish} /> : null}
    </div>
  );
}
