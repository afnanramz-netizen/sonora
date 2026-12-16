"use client";

import { Check, ListPlus, Loader2, Plus } from "lucide-react";
import { useState, useTransition, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { Modal } from "@/components/ui/modal";
import { TextField } from "@/components/ui/text-field";
import { useToast } from "@/components/providers/toast-provider";
import { trackKey, type TrackRef } from "@/lib/library/track-ref";
import { MAX_PLAYLISTS, PLAYLIST_NAME_MAX, VISIBILITY_LABEL } from "@/lib/playlists/schema";
import { cn } from "@/lib/utils/cn";

import { addToPlaylistAction, createPlaylistAction } from "../actions";
import { useMyPlaylists } from "../use-my-playlists";
import { VisibilityIcon } from "../visibility";

import { PlaylistCover } from "./playlist-cover";
import { attempt } from "@/lib/actions/attempt";

const MIGRATION_FILE = "supabase/migrations/20261213210000_playlists.sql";

/**
 * The "add to playlist" button on a song. It opens a list of the member's own
 * playlists (showing which already hold the song) and a way to start a new one.
 * Only the song's provider and id are saved.
 */
export function AddToPlaylistButton({ track, title, className }: { track: TrackRef; title: string; className?: string }) {
  const [open, setOpen] = useState(false);
  // The dialog is built the first time it is asked for, not for every row on the page.
  const [built, setBuilt] = useState(false);

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`Add ${title} to a playlist`}
        onClick={() => {
          setBuilt(true);
          setOpen(true);
        }}
        className={cn("inline-flex size-10 shrink-0 items-center justify-center rounded-full text-ink-faint transition-colors hover:text-ink", className)}
      >
        <ListPlus className="size-[20px]" aria-hidden="true" />
      </button>
      {built ? <AddToPlaylistDialog open={open} onClose={() => setOpen(false)} track={track} title={title} /> : null}
    </>
  );
}

function AddToPlaylistDialog({ open, onClose, track, title }: { open: boolean; onClose: () => void; track: TrackRef; title: string }) {
  const toast = useToast();
  const { state, reload, markAdded } = useMyPlaylists({ containing: trackKey(track), enabled: open });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newError, setNewError] = useState<string | null>(null);
  // Said inside the dialog: a message on the page behind it would be hidden by the dialog.
  const [notice, setNotice] = useState<{ tone: "danger" | "info"; text: string } | null>(null);
  const [pending, startWork] = useTransition();

  function add(playlistId: string, playlistName: string) {
    setBusyId(playlistId);
    setNotice(null);
    startWork(async () => {
      const result = await attempt(() => addToPlaylistAction({ playlistId, refs: [track] }));
      setBusyId(null);
      if (!result.ok) {
        setNotice({ tone: "danger", text: result.error.message });
        return;
      }
      // Added or already there: either way the row now says "Added".
      markAdded(playlistId, result.data.added);
      setNotice({ tone: "info", text: result.data.added > 0 ? `Added to ${playlistName}.` : `It was already in ${playlistName}.` });
    });
  }

  function createAndAdd(event: FormEvent) {
    event.preventDefault();
    setNewError(null);
    setNotice(null);
    startWork(async () => {
      const created = await attempt(() => createPlaylistAction({ name: newName, visibility: "private" }));
      if (!created.ok) {
        setNewError(created.error.fieldErrors?.name?.[0] ?? created.error.message);
        return;
      }
      const added = await attempt(() => addToPlaylistAction({ playlistId: created.data.id, refs: [track] }));
      if (!added.ok) {
        setCreating(false);
        setNewName("");
        reload();
        setNotice({ tone: "danger", text: `The playlist was created, but the song was not added: ${added.error.message}` });
        return;
      }
      toast({ title: `Created ${newName.trim().replace(/\s+/g, " ")} and added the song`, tone: "success" });
      setCreating(false);
      setNewName("");
      onClose();
    });
  }

  const full = state.phase === "ready" && state.items.length >= MAX_PLAYLISTS;

  return (
    <Modal open={open} onClose={onClose} title="Add to playlist" description={`Choose a playlist for ${title}.`}>
      {state.phase === "loading" ? (
        <ul aria-busy="true" aria-label="Loading your playlists" className="space-y-2">
          {[0, 1, 2].map((n) => (
            <li key={n} className="h-14 animate-pulse rounded-control bg-ink/10" />
          ))}
        </ul>
      ) : null}

      {state.phase === "failed" ? (
        state.storageMissing ? (
          <FormAlert tone="info">
            {state.failure} Run the file <code className="break-all">{MIGRATION_FILE}</code> in the Supabase SQL Editor, then try again.
          </FormAlert>
        ) : (
          <FormAlert tone="danger">
            {state.failure}{" "}
            <button type="button" onClick={reload} className="font-semibold underline underline-offset-2">
              Try again
            </button>
          </FormAlert>
        )
      ) : null}

      {state.phase === "ready" ? (
        <div className="space-y-4">
          {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}
          {state.items.length === 0 ? <p className="text-sm text-ink-muted">You have no playlists yet. Make your first one below.</p> : null}

          {state.items.length > 0 ? (
            <ul className="-mr-2 max-h-[45vh] space-y-2 overflow-y-auto pr-2">
              {state.items.map((playlist) => {
                const has = state.containing.has(playlist.id);
                const busy = busyId === playlist.id;
                return (
                  <li key={playlist.id} className="glass flex items-center gap-3 rounded-control p-2.5">
                    <PlaylistCover id={playlist.id} className="size-11" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">{playlist.name}</p>
                      <p className="flex items-center gap-1.5 text-xs text-ink-muted">
                        <VisibilityIcon visibility={playlist.visibility} className="size-3" />
                        {VISIBILITY_LABEL[playlist.visibility]} · {playlist.trackCount} {playlist.trackCount === 1 ? "song" : "songs"}
                      </p>
                    </div>
                    {has ? (
                      <span className="inline-flex h-10 items-center gap-1.5 px-3 text-[13px] font-semibold text-success">
                        <Check className="size-4" aria-hidden="true" /> Added
                      </span>
                    ) : (
                      <Button variant="secondary" size="sm" onClick={() => add(playlist.id, playlist.name)} disabled={pending} aria-label={`Add to ${playlist.name}`}>
                        {busy ? <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : <Plus className="size-4" aria-hidden="true" />}
                        Add
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : null}

          {creating ? (
            <form onSubmit={createAndAdd} noValidate className="space-y-3">
              <TextField
                label="New playlist name"
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                maxLength={PLAYLIST_NAME_MAX + 20}
                autoComplete="off"
                autoFocus
                error={newError ?? undefined}
                hint="It starts private. You can change that later."
              />
              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setCreating(false)} className="h-10 rounded-full px-4 text-[13px] font-semibold text-ink-muted hover:bg-ink/8 hover:text-ink">
                  Cancel
                </button>
                <Button type="submit" size="sm" disabled={pending}>
                  Create and add
                </Button>
              </div>
            </form>
          ) : full ? (
            <p className="text-sm text-ink-muted">You have {MAX_PLAYLISTS} playlists, the most SONORA allows. Delete one to make another.</p>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setCreating(true)}>
              <Plus className="size-4" aria-hidden="true" /> New playlist
            </Button>
          )}
        </div>
      ) : null}
    </Modal>
  );
}
