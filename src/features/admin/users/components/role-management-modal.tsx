"use client";

import { useId, useMemo, useState } from "react";

import { attemptWithin } from "@/lib/actions/attempt";

import { AdminModal } from "../../components/admin-modal";
import { AdminButton } from "../../components/primitives";
import { ROLE_LABEL, type AdminRole } from "../../roles";
import { setUserRoleAction } from "../actions";
import { roleLabel } from "../format";
import { ASSIGNABLE_ROLES, roleChangeProblem } from "../permissions";

type Choice = AdminRole | "member";

/**
 * Changing someone's administrator role. Options this administrator may not choose are shown but cannot be picked, with
 * the reason; the database refuses them regardless. Nobody changes their own role, and the last active super admin is
 * protected by the database.
 */
export function RoleManagementModal({ target, current, viewer, onClose, onDone }: { target: { id: string; name: string }; current: AdminRole | null; viewer: { name: string; role: AdminRole }; onClose: () => void; onDone: (message: string) => void }) {
  const ids = useId();
  const [choice, setChoice] = useState<Choice>(current ?? "member");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = reason.trim();
  const next: AdminRole | null = choice === "member" ? null : choice;
  const problem = useMemo(() => roleChangeProblem(viewer.role, current, next, false), [viewer.role, current, next]);
  const valid = problem === null && trimmed.length >= 5 && trimmed.length <= 500;

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    const result = await attemptWithin(20_000, () => setUserRoleAction({ userId: target.id, role: next, reason: trimmed }));
    setBusy(false);
    if (!result.ok) {
      setError(result.error.fieldErrors?.reason?.[0] ?? result.error.message);
      return;
    }
    onDone(next ? `${target.name} now has the ${ROLE_LABEL[next]} role.` : `${target.name} is now a regular member.`);
  };

  const options: { value: Choice; label: string; blocked: string | null }[] = [
    { value: "member", label: "Regular member (no administrator role)", blocked: viewer.role === "admin" && (current === "admin" || current === "super_admin") ? roleChangeProblem(viewer.role, current, null, false) : null },
    ...ASSIGNABLE_ROLES.map((r) => ({ value: r as Choice, label: ROLE_LABEL[r], blocked: viewer.role === "admin" && (r === "admin" || r === "super_admin" || current === "admin" || current === "super_admin") ? "Only a super admin can do this." : null })),
  ];

  return (
    <AdminModal open onClose={onClose} title={`Change ${target.name}'s role`} description={`Now: ${roleLabel(current)}. A role decides which parts of the Control Room a person can open and what they can do there.`}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-[var(--cr-muted)]">New role</legend>
          <div className="space-y-1.5">
            {options.map((option) => (
              <label key={option.value} className={`flex min-h-10 items-start gap-2.5 rounded-lg border px-3 py-2 text-sm ${option.blocked ? "cursor-not-allowed border-[var(--cr-line)] opacity-50" : "cursor-pointer border-[var(--cr-line-strong)] hover:bg-[rgb(255_255_255/0.05)]"}`}>
                <input type="radio" name={`${ids}-role`} value={option.value} checked={choice === option.value} disabled={Boolean(option.blocked)} onChange={() => setChoice(option.value)} className="mt-1" />
                <span>
                  {option.label}
                  {option.value === current || (option.value === "member" && current === null) ? <span className="ml-2 text-xs text-[var(--cr-faint)]">(current)</span> : null}
                  {option.blocked ? <span className="block text-xs text-[var(--cr-faint)]">{option.blocked}</span> : null}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {problem && choice !== (current ?? "member") ? (
          <p role="status" className="text-xs text-[var(--cr-warn)]">
            {problem}
          </p>
        ) : null}
        <div>
          <label htmlFor={`${ids}-reason`} className="mb-1.5 block text-sm font-medium text-[var(--cr-muted)]">
            Reason (kept in the account history)
          </label>
          <textarea id={`${ids}-reason`} className="cr-input !min-h-20 !py-2" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} rows={3} />
          <p className="mt-1 text-right text-xs text-[var(--cr-faint)] cr-num">{trimmed.length}/500</p>
        </div>
        <p className="rounded-lg border border-[var(--cr-line)] px-3 py-2 text-xs leading-5 text-[var(--cr-muted)]">
          Recorded under your name: {viewer.name} ({roleLabel(viewer.role)}). SONORA always keeps at least one active super admin.
        </p>
        {error ? (
          <p role="alert" className="text-sm text-[var(--cr-bad)]">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-3">
          <AdminButton tone="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </AdminButton>
          <AdminButton type="submit" tone="primary" disabled={!valid || busy}>
            {busy ? "Working…" : "Change role"}
          </AdminButton>
        </div>
      </form>
    </AdminModal>
  );
}
