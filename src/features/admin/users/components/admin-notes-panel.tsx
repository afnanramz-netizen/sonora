"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { attemptWithin } from "@/lib/actions/attempt";

import { AdminModal } from "../../components/admin-modal";
import { AdminButton, AdminCard, AdminEmptyState, AdminErrorState } from "../../components/primitives";
import type { AdminRole } from "../../roles";
import { addUserNoteAction, deleteUserNoteAction, updateUserNoteAction } from "../actions";
import { roleLabel, utcDateTime } from "../format";
import { rankOf } from "../permissions";
import type { AdminNote } from "../types";

/**
 * Internal notes about an account, for the team. They are never shown to the person: the table has no access for members
 * at all, and "Download my data" does not read it. Only the author changes a note's words. The author, a super admin, or an
 * admin over someone of lower rank may delete it. (The database enforces this; the buttons only show what will work.)
 */
export function AdminNotesPanel({ userId, notes, failure, viewerRole }: { userId: string; notes: readonly AdminNote[]; failure: string | null; viewerRole: AdminRole }) {
  const router = useRouter();
  const ids = useId();
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [removing, setRemoving] = useState<AdminNote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mayRemoveOthers = (authorRole: AdminRole | null) => viewerRole === "super_admin" || (viewerRole === "admin" && rankOf("admin") > rankOf(authorRole));

  const finish = (result: { ok: boolean; error?: { message: string } }, after: () => void) => {
    setBusy(false);
    if (!result.ok) {
      setError(result.error?.message ?? "That did not work.");
      return;
    }
    setError(null);
    after();
    router.refresh();
  };

  const add = async () => {
    const text = draft.trim();
    if (!text || busy) return;
    setBusy(true);
    finish(await attemptWithin(20_000, () => addUserNoteAction({ userId, note: text })), () => setDraft(""));
  };
  const save = async () => {
    if (!editing || !editing.text.trim() || busy) return;
    setBusy(true);
    finish(await attemptWithin(20_000, () => updateUserNoteAction({ noteId: editing.id, note: editing.text.trim() })), () => setEditing(null));
  };
  const remove = async () => {
    if (!removing || busy) return;
    setBusy(true);
    finish(await attemptWithin(20_000, () => deleteUserNoteAction({ noteId: removing.id })), () => setRemoving(null));
  };

  return (
    <AdminCard title="Administrative notes">
      <p className="mb-4 text-xs leading-5 text-[var(--cr-faint)]">Private to the team. The person can never see these.</p>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <label htmlFor={`${ids}-new`} className="sr-only">
          New note
        </label>
        <textarea id={`${ids}-new`} className="cr-input !min-h-20 !py-2" placeholder="Write a note for the team…" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={1000} rows={3} />
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="cr-num text-xs text-[var(--cr-faint)]">{draft.trim().length}/1000</span>
          <AdminButton type="submit" tone="secondary" data-size="sm" disabled={busy || draft.trim().length === 0}>
            {busy && !editing && !removing ? "Saving…" : "Add note"}
          </AdminButton>
        </div>
      </form>

      {error ? (
        <p role="alert" className="mt-3 text-sm text-[var(--cr-bad)]">
          {error}
        </p>
      ) : null}

      <div className="mt-5">
        {failure ? (
          <AdminErrorState title="The notes could not be loaded">{failure}</AdminErrorState>
        ) : notes.length === 0 ? (
          <AdminEmptyState title="No notes yet">Add one above when something about this account is worth remembering.</AdminEmptyState>
        ) : (
          <ul className="space-y-3">
            {notes.map((note) => {
              const mayEdit = note.mine;
              const mayDelete = note.mine || mayRemoveOthers(note.authorRole);
              const edited = new Date(note.updatedAt).getTime() - new Date(note.createdAt).getTime() > 2000;
              return (
                <li key={note.id} className="rounded-xl border border-[var(--cr-line)] bg-[rgb(255_255_255/0.025)] p-3.5">
                  {editing?.id === note.id ? (
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        void save();
                      }}
                    >
                      <label htmlFor={`${ids}-edit`} className="sr-only">
                        Edit note
                      </label>
                      <textarea id={`${ids}-edit`} className="cr-input !min-h-20 !py-2" value={editing.text} onChange={(event) => setEditing({ id: note.id, text: event.target.value })} maxLength={1000} rows={3} autoFocus />
                      <div className="mt-2 flex justify-end gap-2">
                        <AdminButton tone="ghost" data-size="sm" onClick={() => setEditing(null)} disabled={busy}>
                          Cancel
                        </AdminButton>
                        <AdminButton type="submit" tone="primary" data-size="sm" disabled={busy || editing.text.trim().length === 0}>
                          Save
                        </AdminButton>
                      </div>
                    </form>
                  ) : (
                    <>
                      <p className="text-sm leading-6 whitespace-pre-wrap">{note.note}</p>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--cr-faint)]">
                        <span>
                          {note.authorName ?? "An administrator who has since left"}
                          {note.authorRole ? ` (${roleLabel(note.authorRole)})` : ""} · <time dateTime={note.createdAt}>{utcDateTime(note.createdAt)}</time>
                          {edited ? <> · edited <time dateTime={note.updatedAt}>{utcDateTime(note.updatedAt)}</time></> : null}
                        </span>
                        {mayEdit || mayDelete ? (
                          <span className="flex gap-1">
                            {mayEdit ? (
                              <button type="button" className="cr-icon-btn !size-8" aria-label="Edit this note" onClick={() => setEditing({ id: note.id, text: note.note })}>
                                <Pencil className="size-3.5" aria-hidden="true" />
                              </button>
                            ) : null}
                            {mayDelete ? (
                              <button type="button" className="cr-icon-btn !size-8" aria-label="Delete this note" onClick={() => setRemoving(note)}>
                                <Trash2 className="size-3.5" aria-hidden="true" />
                              </button>
                            ) : null}
                          </span>
                        ) : null}
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {removing ? (
        <AdminModal open onClose={() => setRemoving(null)} title="Delete this note?" description="It is removed for the whole team. The deletion is recorded in the audit log.">
          <p className="mb-4 rounded-lg border border-[var(--cr-line)] px-3 py-2 text-sm whitespace-pre-wrap text-[var(--cr-muted)]">{removing.note}</p>
          <div className="flex justify-end gap-3">
            <AdminButton tone="ghost" onClick={() => setRemoving(null)} disabled={busy}>
              Keep it
            </AdminButton>
            <AdminButton tone="danger" onClick={() => void remove()} disabled={busy}>
              {busy ? "Deleting…" : "Delete note"}
            </AdminButton>
          </div>
        </AdminModal>
      ) : null}
    </AdminCard>
  );
}
