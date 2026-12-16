"use client";

import { ArrowLeft, Copy, Heart, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SearchBar } from "@/components/ui/search-bar";
import { useToast } from "@/components/providers/toast-provider";
import { trackKey } from "@/lib/library/track-ref";
import { describeTotalDuration, totalDurationMs } from "@/lib/playlists/duration";
import { VISIBILITY_HELP, VISIBILITY_LABEL, type PlaylistDetail } from "@/lib/playlists/schema";

import type { CollectionEntry } from "@/features/library/collection-state";
import { useTrackCollection } from "@/features/library/use-track-collection";

import { addLikedToPlaylistAction, deletePlaylistAction, duplicatePlaylistAction, moveInPlaylistAction, removeFromPlaylistAction } from "../actions";
import { VisibilityIcon } from "../visibility";

import { PlayAllButtons } from "@/features/player/components/play-all-buttons";
import { CopyLinkButton } from "./copy-link-button";
import { PlaylistCover } from "./playlist-cover";
import { PlaylistFormDialog } from "./playlist-form-dialog";
import { PlaylistTrackList } from "./playlist-track-list";
import { attempt } from "@/lib/actions/attempt";

/**
 * One playlist. The owner can rename it, change who can open it, add liked songs,
 * remove songs, drag them into a new order, copy or delete it. Anyone else who is
 * allowed to open it (a public or link-only playlist) can listen-through the
 * list, like and add its songs elsewhere, and save a copy. Each song's details are
 * read live from Spotify or YouTube; the playlist stores only their ids.
 */
export function PlaylistView({ playlist }: { playlist: PlaylistDetail }) {
  const router = useRouter();
  const toast = useToast();
  const { state, loadMore, retry, retryDetails, reload, removeEntry, moveEntryTo, snapshot, restore } = useTrackCollection({
    kind: "playlist",
    provider: null,
    order: "newest",
    playlistId: playlist.id,
  });

  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [working, startWorking] = useTransition();

  const isOwner = playlist.isOwner;
  const ready = state.phase === "ready";
  const count = ready ? state.total : playlist.trackCount;

  // The total length is known only once every song is loaded and every length is known.
  const allLoaded = ready && state.nextCursor === null && !state.resolving;
  const lengthMs = allLoaded ? totalDurationMs(state.entries.map((entry) => state.resolved[trackKey(entry)])) : null;

  async function remove(entry: CollectionEntry) {
    if (!entry.trackId) return;
    const before = snapshot();
    removeEntry(trackKey(entry));
    const result = await attempt(() => removeFromPlaylistAction({ playlistId: playlist.id, trackId: entry.trackId }));
    if (!result.ok) {
      restore(before);
      toast({ title: "Could not remove that song", description: result.error.message, tone: "warning" });
    }
  }

  async function move(entry: CollectionEntry, target: CollectionEntry) {
    if (!entry.trackId || !target.trackId) return;
    const before = snapshot();
    moveEntryTo(trackKey(entry), trackKey(target));
    const result = await attempt(() => moveInPlaylistAction({ playlistId: playlist.id, trackId: entry.trackId, targetId: target.trackId }));
    if (!result.ok) {
      restore(before);
      toast({ title: "Could not move that song", description: result.error.message, tone: "warning" });
    }
  }

  function addLiked() {
    startWorking(async () => {
      const result = await attempt(() => addLikedToPlaylistAction({ playlistId: playlist.id }));
      if (!result.ok) {
        toast({ title: "Could not add your liked songs", description: result.error.message, tone: "warning" });
        return;
      }
      if (result.data.added === 0) {
        toast({ title: "Nothing new to add", description: "Every liked song is already in this playlist, or you have none yet.", tone: "info" });
        return;
      }
      toast({
        title: `Added ${result.data.added} liked ${result.data.added === 1 ? "song" : "songs"}`,
        description: result.data.truncated ? "Some did not fit: a playlist holds up to 1,000 songs." : undefined,
        tone: "success",
      });
      reload();
    });
  }

  function copyPlaylist() {
    startWorking(async () => {
      const result = await attempt(() => duplicatePlaylistAction({ playlistId: playlist.id }));
      if (!result.ok) {
        toast({ title: "Could not copy that playlist", description: result.error.message, tone: "warning" });
        return;
      }
      toast({ title: isOwner ? "Playlist duplicated" : "Saved to your playlists", description: "The copy is private to you.", tone: "success" });
      router.push(`/playlists/${result.data.id}`);
    });
  }

  function confirmDelete() {
    startWorking(async () => {
      const result = await attempt(() => deletePlaylistAction({ playlistId: playlist.id }));
      if (!result.ok) {
        setConfirmingDelete(false);
        toast({ title: "Could not delete that playlist", description: result.error.message, tone: "warning" });
        return;
      }
      toast({ title: "Playlist deleted", tone: "success" });
      router.push("/library?tab=playlists");
    });
  }

  return (
    <div>
      <Link
        href="/library?tab=playlists"
        className="inline-flex h-10 items-center gap-1.5 rounded-full pr-3 text-sm font-semibold text-ink-muted transition-colors hover:text-ink"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> Your playlists
      </Link>

      <header className="mt-4 flex flex-col gap-5 sm:flex-row sm:items-end">
        <PlaylistCover id={playlist.id} className="size-32 sm:size-44" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={playlist.visibility === "private" ? "neutral" : "accent"}>
              <VisibilityIcon visibility={playlist.visibility} className="mr-1.5 size-3" />
              {VISIBILITY_LABEL[playlist.visibility]}
            </Badge>
            {!isOwner ? <Badge tone="neutral">Shared with you</Badge> : null}
          </div>
          <h1 id="page-title" className="mt-3 font-display text-[clamp(2rem,4.2vw,3.25rem)] leading-[1.05] break-words text-ink">
            {playlist.name}
          </h1>
          {playlist.description ? <p className="mt-2 max-w-2xl text-[15px] leading-7 text-ink-muted">{playlist.description}</p> : null}
          <p className="mt-3 text-sm text-ink-muted">
            {!isOwner && playlist.ownerName ? `By ${playlist.ownerName} · ` : ""}
            {count} {count === 1 ? "song" : "songs"}
            {lengthMs ? ` · ${describeTotalDuration(lengthMs)}` : ""}
          </p>
          {isOwner ? <p className="mt-1 text-xs text-ink-faint">{VISIBILITY_HELP[playlist.visibility]}</p> : null}
        </div>
      </header>

      <div className="mt-6 flex flex-wrap items-center gap-2.5">
        <PlayAllButtons source={{ kind: "playlist", playlistId: playlist.id }} disabled={count === 0} />
        {isOwner ? (
          <>
            <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
              <Pencil className="size-4" aria-hidden="true" /> Edit
            </Button>
            <Button variant="secondary" size="sm" onClick={addLiked} disabled={working}>
              <Heart className="size-4" aria-hidden="true" /> Add liked songs
            </Button>
            {playlist.visibility !== "private" ? <CopyLinkButton playlistId={playlist.id} /> : null}
            <Button variant="secondary" size="sm" onClick={copyPlaylist} disabled={working}>
              <Copy className="size-4" aria-hidden="true" /> Duplicate
            </Button>
            <Button variant="danger" size="sm" onClick={() => setConfirmingDelete(true)} disabled={working}>
              <Trash2 className="size-4" aria-hidden="true" /> Delete
            </Button>
          </>
        ) : (
          <Button size="sm" onClick={copyPlaylist} disabled={working}>
            <Copy className="size-4" aria-hidden="true" /> Save a copy to my playlists
          </Button>
        )}
      </div>

      <div className="mt-8 flex flex-col gap-4">
        <SearchBar value={query} onChange={setQuery} label="Search this playlist" placeholder="Search by title, artist or album..." className="w-full max-w-sm" />
        <PlaylistTrackList
          state={state}
          isOwner={isOwner}
          playlistName={playlist.name}
          query={query}
          connectHref={`/auth/spotify/start?next=/playlists/${playlist.id}`}
          onMove={(entry, target) => void move(entry, target)}
          onRemove={(entry) => void remove(entry)}
          onLoadMore={() => loadMore()}
          onRetry={retry}
          onRetryDetails={retryDetails}
        />
      </div>

      {isOwner ? (
        <PlaylistFormDialog
          open={editing}
          onClose={() => setEditing(false)}
          playlist={playlist}
          onSaved={() => {
            toast({ title: "Playlist saved", tone: "success" });
            router.refresh();
          }}
        />
      ) : null}

      {isOwner ? (
      <Modal
        open={confirmingDelete}
        onClose={() => setConfirmingDelete(false)}
        size="sm"
        title="Delete this playlist?"
        description={`“${playlist.name}” and its list of ${count} ${count === 1 ? "song" : "songs"} will be deleted. The songs themselves are not touched. This cannot be undone.`}
      >
        <div className="flex justify-end gap-3">
          <button type="button" onClick={() => setConfirmingDelete(false)} className="h-11 rounded-full px-5 text-sm font-semibold text-ink-muted transition-colors hover:bg-ink/8 hover:text-ink">
            Keep it
          </button>
          <Button variant="danger" onClick={confirmDelete} disabled={working}>
            Delete playlist
          </Button>
        </div>
      </Modal>
      ) : null}
    </div>
  );
}
