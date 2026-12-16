"use client";

import { Loader2 } from "lucide-react";
import { useState, useTransition, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { Modal } from "@/components/ui/modal";
import { RadioGroup } from "@/components/ui/radio-group";
import { TextField } from "@/components/ui/text-field";
import { PLAYLIST_DESCRIPTION_MAX, PLAYLIST_NAME_MAX, PLAYLIST_VISIBILITIES, VISIBILITY_HELP, VISIBILITY_LABEL, type PlaylistVisibility } from "@/lib/playlists/schema";
import type { FieldErrors } from "@/types/result";

import { createPlaylistAction, updatePlaylistAction } from "../actions";
import { attempt } from "@/lib/actions/attempt";

export interface EditablePlaylist {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly visibility: PlaylistVisibility;
}

const VISIBILITY_OPTIONS = PLAYLIST_VISIBILITIES.map((value) => ({ value, label: VISIBILITY_LABEL[value], description: VISIBILITY_HELP[value] }));

/** Make a playlist, or change one's name, description and who can open it. */
export function PlaylistFormDialog({
  open,
  onClose,
  playlist,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  /** Leave out to make a new playlist. */
  playlist?: EditablePlaylist | null;
  /** Called with the playlist's id once it is saved. */
  onSaved: (id: string) => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={playlist ? "Edit playlist" : "New playlist"}
      description={playlist ? "Change its name, description or who can open it." : "Give it a name. Only you can see it until you choose to share it."}
    >
      {/* Mounted only while open, so the form starts fresh every time. */}
      {open ? <PlaylistForm playlist={playlist ?? null} onClose={onClose} onSaved={onSaved} /> : null}
    </Modal>
  );
}

function PlaylistForm({ playlist, onClose, onSaved }: { playlist: EditablePlaylist | null; onClose: () => void; onSaved: (id: string) => void }) {
  const [name, setName] = useState(playlist?.name ?? "");
  const [description, setDescription] = useState(playlist?.description ?? "");
  const [visibility, setVisibility] = useState<PlaylistVisibility>(playlist?.visibility ?? "private");
  const [message, setMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [pending, startSaving] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    setMessage(null);
    setFieldErrors({});
    startSaving(async () => {
      const result = playlist
        ? await attempt(() => updatePlaylistAction({ playlistId: playlist.id, name, description, visibility }))
        : await attempt(() => createPlaylistAction({ name, description, visibility }));
      if (!result.ok) {
        setFieldErrors(result.error.fieldErrors ?? {});
        setMessage(result.error.fieldErrors?.name || result.error.fieldErrors?.description ? null : result.error.message);
        return;
      }
      onSaved(playlist ? playlist.id : (result.data as { id: string }).id);
      onClose();
    });
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      {message ? <FormAlert tone="danger">{message}</FormAlert> : null}
      <TextField
        label="Name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={PLAYLIST_NAME_MAX + 20}
        autoComplete="off"
        required
        error={fieldErrors.name?.[0]}
        hint={`Up to ${PLAYLIST_NAME_MAX} characters.`}
      />
      <TextField
        label="Description (optional)"
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        maxLength={PLAYLIST_DESCRIPTION_MAX + 20}
        autoComplete="off"
        error={fieldErrors.description?.[0]}
        hint={`Up to ${PLAYLIST_DESCRIPTION_MAX} characters.`}
      />
      <RadioGroup legend="Who can open it" options={VISIBILITY_OPTIONS} value={visibility} onChange={setVisibility} />
      <div className="flex justify-end gap-3">
        <button type="button" onClick={onClose} className="h-11 rounded-full px-5 text-sm font-semibold text-ink-muted transition-colors hover:bg-ink/8 hover:text-ink">
          Cancel
        </button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? (
            <>
              <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" /> Saving...
            </>
          ) : playlist ? (
            "Save changes"
          ) : (
            "Create playlist"
          )}
        </Button>
      </div>
    </form>
  );
}
