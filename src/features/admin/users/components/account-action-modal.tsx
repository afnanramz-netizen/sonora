"use client";

import { useId, useState } from "react";

import { attemptWithin } from "@/lib/actions/attempt";
import type { ActionResult } from "@/types/result";

import { AdminModal } from "../../components/admin-modal";
import { AdminButton } from "../../components/primitives";
import type { AdminRole } from "../../roles";
import { deactivateUserAction, restoreUserAction, suspendUserAction, warnUserAction } from "../actions";
import { daysLabel, roleLabel } from "../format";
import { SUSPENSION_DAYS, WARNING_CATEGORIES, WARNING_LABEL, type WarningCategory } from "../types";

export type ActionKind = "suspend" | "restore" | "deactivate" | "reactivate" | "warn";

const COPY: Record<ActionKind, { title: (name: string) => string; body: string; button: string; done: (name: string) => string; tone: "primary" | "danger" }> = {
  suspend: {
    title: (name) => `Suspend ${name}?`,
    body: "They will not be able to use SONORA until the suspension ends or an administrator restores them. Nothing of theirs is deleted.",
    button: "Suspend account",
    done: (name) => `${name} is suspended.`,
    tone: "danger",
  },
  restore: {
    title: (name) => `Restore ${name}?`,
    body: "Their account works again straight away.",
    button: "Restore account",
    done: (name) => `${name} is restored.`,
    tone: "primary",
  },
  deactivate: {
    title: (name) => `Deactivate ${name}?`,
    body: "They will not be able to use SONORA until an admin reactivates the account. Nothing is deleted: their profile, rooms and playlists stay as they are.",
    button: "Deactivate account",
    done: (name) => `${name} is deactivated.`,
    tone: "danger",
  },
  reactivate: {
    title: (name) => `Reactivate ${name}?`,
    body: "Their account works again straight away.",
    button: "Reactivate account",
    done: (name) => `${name} is reactivated.`,
    tone: "primary",
  },
  warn: {
    title: (name) => `Warn ${name}?`,
    body: "A warning is written on their account history for the team to see. It is not sent to them: SONORA has no way to notify a member of one yet.",
    button: "Record warning",
    done: (name) => `A warning is recorded for ${name}.`,
    tone: "primary",
  },
};

/**
 * One confirmation dialog for the five actions that need a written reason. It says what will happen, whose name it will
 * be recorded under, and refuses to send anything the database would refuse. The server and the database check everything
 * again; this is the polite first line.
 */
export function AccountActionModal({ kind, target, viewer, onClose, onDone }: { kind: ActionKind; target: { id: string; name: string }; viewer: { name: string; role: AdminRole }; onClose: () => void; onDone: (message: string) => void }) {
  const copy = COPY[kind];
  const ids = useId();
  const [reason, setReason] = useState("");
  const [days, setDays] = useState<number>(7);
  const [category, setCategory] = useState<WarningCategory>("spam");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = reason.trim();
  const valid = trimmed.length >= 5 && trimmed.length <= 500;

  const call = (): Promise<ActionResult<unknown>> => {
    switch (kind) {
      case "suspend":
        return suspendUserAction({ userId: target.id, reason: trimmed, days });
      case "restore":
      case "reactivate":
        return restoreUserAction({ userId: target.id, reason: trimmed });
      case "deactivate":
        return deactivateUserAction({ userId: target.id, reason: trimmed });
      case "warn":
        return warnUserAction({ userId: target.id, category, reason: trimmed });
    }
  };

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    const result = await attemptWithin(20_000, call);
    setBusy(false);
    if (!result.ok) {
      setError(result.error.fieldErrors?.reason?.[0] ?? result.error.message);
      return;
    }
    onDone(copy.done(target.name));
  };

  return (
    <AdminModal open onClose={onClose} title={copy.title(target.name)} description={copy.body}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {kind === "suspend" ? (
          <div>
            <label htmlFor={`${ids}-days`} className="mb-1.5 block text-sm font-medium text-[var(--cr-muted)]">
              How long
            </label>
            <select id={`${ids}-days`} className="cr-input" value={days} onChange={(event) => setDays(Number(event.target.value))}>
              {SUSPENSION_DAYS.map((d) => (
                <option key={d} value={d}>
                  {daysLabel(d)}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {kind === "warn" ? (
          <div>
            <label htmlFor={`${ids}-category`} className="mb-1.5 block text-sm font-medium text-[var(--cr-muted)]">
              Category
            </label>
            <select id={`${ids}-category`} className="cr-input" value={category} onChange={(event) => setCategory(event.target.value as WarningCategory)}>
              {WARNING_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {WARNING_LABEL[c]}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div>
          <label htmlFor={`${ids}-reason`} className="mb-1.5 block text-sm font-medium text-[var(--cr-muted)]">
            Reason (kept in the account history)
          </label>
          <textarea id={`${ids}-reason`} className="cr-input !min-h-24 !py-2" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} rows={3} aria-describedby={`${ids}-count`} aria-invalid={reason.length > 0 && !valid ? true : undefined} />
          <p id={`${ids}-count`} className="mt-1 flex justify-between text-xs text-[var(--cr-faint)]">
            <span>{trimmed.length < 5 ? "At least 5 characters." : "Plain words: what happened and why."}</span>
            <span className="cr-num">{trimmed.length}/500</span>
          </p>
        </div>
        <p className="rounded-lg border border-[var(--cr-line)] px-3 py-2 text-xs leading-5 text-[var(--cr-muted)]">
          Recorded under your name: {viewer.name} ({roleLabel(viewer.role)}), with the time. This goes in the audit log too.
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
          <AdminButton type="submit" tone={copy.tone === "danger" ? "danger" : "primary"} disabled={!valid || busy}>
            {busy ? "Working…" : copy.button}
          </AdminButton>
        </div>
      </form>
    </AdminModal>
  );
}
