"use client";

import { Check, ListPlus, Loader2, Share2 } from "lucide-react";
import Link from "next/link";
import { useState, useTransition, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { Modal } from "@/components/ui/modal";
import { RadioGroup } from "@/components/ui/radio-group";
import { TextField } from "@/components/ui/text-field";
import { useToast } from "@/components/providers/toast-provider";
import type { LibraryProvider } from "@/lib/library/track-ref";
import { PLAYLIST_NAME_MAX, SHAREABLE_VISIBILITIES, VISIBILITY_HELP, VISIBILITY_LABEL } from "@/lib/playlists/schema";

import { addLikedToPlaylistAction, shareLikedSongsAction } from "../actions";
import { useMyPlaylists } from "../use-my-playlists";

import { CopyLinkButton } from "./copy-link-button";
import { PlaylistCover } from "./playlist-cover";
import { attempt } from "@/lib/actions/attempt";

const MIGRATION_FILE = "supabase/migrations/20261213210000_playlists.sql";
const SHARE_OPTIONS = SHAREABLE_VISIBILITIES.map((value) => ({ value, label: VISIBILITY_LABEL[value], description: VISIBILITY_HELP[value] }));

const sourceWords = (provider: LibraryProvider | null) => (provider === "spotify" ? "Spotify" : provider === "youtube" ? "YouTube" : "");

/**
 * The two things the Liked Songs page can do with playlists: copy the liked songs
 * onto a playlist the member already has, or share them (a NEW playlist made from
 * them, link-only or public). Both copy the songs as they are now; later likes are
 * not added automatically. `provider` narrows both to the source chip that is on.
 */
export function LikedSongsActions({ provider }: { provider: LibraryProvider | null }) {
  const [adding, setAdding] = useState(false);
  const [sharing, setSharing] = useState(false);

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setAdding(true)}>
        <ListPlus className="size-4" aria-hidden="true" /> Add to playlist
      </Button>
      <Button variant="secondary" size="sm" onClick={() => setSharing(true)}>
        <Share2 className="size-4" aria-hidden="true" /> Share liked songs
      </Button>
      <AddLikedDialog open={adding} onClose={() => setAdding(false)} provider={provider} />
      <ShareLikedDialog open={sharing} onClose={() => setSharing(false)} provider={provider} />
    </>
  );
}

function AddLikedDialog({ open, onClose, provider }: { open: boolean; onClose: () => void; provider: LibraryProvider | null }) {
  const toast = useToast();
  const { state, reload } = useMyPlaylists({ enabled: open });
  const [busyId, setBusyId] = useState<string | null>(null);
  // A failure is said inside the dialog: a message on the page behind it would be hidden by the dialog.
  const [failure, setFailure] = useState<string | null>(null);
  const [nothingNew, setNothingNew] = useState<string | null>(null);
  const [pending, startWork] = useTransition();
  const which = sourceWords(provider);

  function add(playlistId: string, name: string) {
    setBusyId(playlistId);
    setFailure(null);
    setNothingNew(null);
    startWork(async () => {
      const result = await attempt(() => addLikedToPlaylistAction({ playlistId, provider }));
      setBusyId(null);
      if (!result.ok) {
        setFailure(result.error.message);
        return;
      }
      if (result.data.added === 0) {
        setNothingNew(`Every liked ${which ? `${which} ` : ""}song is already in ${name}, or you have none yet.`);
        return;
      } else {
        toast({
          title: `Added ${result.data.added} liked ${result.data.added === 1 ? "song" : "songs"} to ${name}`,
          description: result.data.truncated ? "Some did not fit: a playlist holds up to 1,000 songs." : undefined,
          tone: "success",
        });
      }
      onClose();
    });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add liked songs to a playlist"
      description={`Copies your liked ${which ? `${which} ` : ""}songs, newest first, to the end of the playlist you choose. Songs already in it are skipped.`}
    >
      {state.phase === "loading" ? <div aria-busy="true" className="h-14 animate-pulse rounded-control bg-ink/10" /> : null}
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
      {failure ? <FormAlert tone="danger">{failure}</FormAlert> : null}
      {nothingNew ? <FormAlert tone="info">Nothing new to add. {nothingNew}</FormAlert> : null}
      {state.phase === "ready" ? (
        state.items.length === 0 ? (
          <p className="text-sm text-ink-muted">You have no playlists yet. Make one in the Playlists tab first, or use “Share liked songs” to make a new one from your liked songs.</p>
        ) : (
          <ul className="-mr-2 max-h-[50vh] space-y-2 overflow-y-auto pr-2">
            {state.items.map((playlist) => (
              <li key={playlist.id} className="glass flex items-center gap-3 rounded-control p-2.5">
                <PlaylistCover id={playlist.id} className="size-11" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{playlist.name}</p>
                  <p className="text-xs text-ink-muted">
                    {playlist.trackCount} {playlist.trackCount === 1 ? "song" : "songs"}
                  </p>
                </div>
                <Button variant="secondary" size="sm" onClick={() => add(playlist.id, playlist.name)} disabled={pending} aria-label={`Add liked songs to ${playlist.name}`}>
                  {busyId === playlist.id ? <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : null}
                  Add
                </Button>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </Modal>
  );
}

function ShareLikedDialog({ open, onClose, provider }: { open: boolean; onClose: () => void; provider: LibraryProvider | null }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Share your liked songs"
      description="Makes a new playlist from your liked songs as they are today, and gives you a link. Songs you like later are not added automatically, and your Liked Songs page itself stays private."
    >
      {/* Mounted only while open, so it starts fresh every time. */}
      {open ? <ShareLikedForm onClose={onClose} provider={provider} /> : null}
    </Modal>
  );
}

function ShareLikedForm({ onClose, provider }: { onClose: () => void; provider: LibraryProvider | null }) {
  const which = sourceWords(provider);
  const [name, setName] = useState(which ? `My liked ${which} songs` : "My liked songs");
  const [visibility, setVisibility] = useState<(typeof SHAREABLE_VISIBILITIES)[number]>("unlisted");
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const [done, setDone] = useState<{ id: string; added: number; truncated: boolean } | null>(null);
  const [pending, startSharing] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    startSharing(async () => {
      const result = await attempt(() => shareLikedSongsAction({ name, visibility, provider }));
      if (!result.ok) {
        setError(result.error.fieldErrors?.name ? { field: "name", message: result.error.fieldErrors.name[0]! } : { message: result.error.message });
        return;
      }
      setDone(result.data);
    });
  }

  if (done) {
    return (
      <div className="space-y-4">
        <FormAlert tone="success">
          <span className="inline-flex items-center gap-1.5">
            <Check className="size-4" aria-hidden="true" /> Shared {done.added} liked {done.added === 1 ? "song" : "songs"}.
          </span>{" "}
          {done.truncated ? "Some did not fit: a playlist holds up to 1,000 songs. " : ""}
          Anyone signed in to SONORA who has the link can open it.
        </FormAlert>
        <div className="flex flex-wrap justify-end gap-3">
          <CopyLinkButton playlistId={done.id} />
          <Button href={`/playlists/${done.id}`} size="sm">
            Open the playlist
          </Button>
          <button type="button" onClick={onClose} className="h-10 rounded-full px-4 text-[13px] font-semibold text-ink-muted hover:bg-ink/8 hover:text-ink">
            Done
          </button>
        </div>
        <p className="text-xs text-ink-faint">
          You can change who can open it, or delete it, from <Link href={`/playlists/${done.id}`} className="underline underline-offset-2">its page</Link>.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      {error && !error.field ? <FormAlert tone="danger">{error.message}</FormAlert> : null}
      <TextField
        label="Playlist name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={PLAYLIST_NAME_MAX + 20}
        autoComplete="off"
        error={error?.field === "name" ? error.message : undefined}
      />
      <RadioGroup legend="Who can open it" options={SHARE_OPTIONS} value={visibility} onChange={setVisibility} />
      <div className="flex justify-end gap-3">
        <button type="button" onClick={onClose} className="h-11 rounded-full px-5 text-sm font-semibold text-ink-muted transition-colors hover:bg-ink/8 hover:text-ink">
          Cancel
        </button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? (
            <>
              <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" /> Sharing...
            </>
          ) : (
            "Create and share"
          )}
        </Button>
      </div>
    </form>
  );
}
