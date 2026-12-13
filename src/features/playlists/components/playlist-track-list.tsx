"use client";

import { GripVertical, Loader2, SearchX, X } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ProviderNotice } from "@/features/music-search/components/provider-notice";
import { ResultRowSkeleton } from "@/features/music-search/components/result-row";
import { trackKey } from "@/lib/library/track-ref";
import { cn } from "@/lib/utils/cn";

import { SavedTrackRow } from "@/features/library/components/saved-track-row";
import { describeAdded, matchesTrackText, moveEntry, unresolvedStatuses, type CollectionEntry, type CollectionState } from "@/features/library/collection-state";

/**
 * The songs of one playlist. For a viewer it is a plain list. For the owner each
 * song also has a handle (drag it, or focus it and press the Up and Down arrow
 * keys) and a remove button. Moving is done without a library: pointer events on
 * the handle work for mouse and touch alike, and the arrow keys make it usable
 * without a pointer. The change shows at once and is put back if the server
 * refuses it.
 */
export function PlaylistTrackList({
  state,
  isOwner,
  playlistName,
  query,
  connectHref,
  onMove,
  onRemove,
  onLoadMore,
  onRetry,
  onRetryDetails,
}: {
  state: CollectionState;
  isOwner: boolean;
  playlistName: string;
  query: string;
  connectHref: string;
  /** Move a song to the place another song holds. Both are track keys. */
  onMove: (entry: CollectionEntry, target: CollectionEntry) => void;
  onRemove: (entry: CollectionEntry) => void;
  onLoadMore: () => void;
  onRetry: () => void;
  onRetryDetails: () => void;
}) {
  const rows = useRef(new Map<string, HTMLLIElement>());
  const handles = useRef(new Map<string, HTMLButtonElement>());
  const dropTarget = useRef<string | null>(null);
  const [drag, setDrag] = useState<{ key: string; targetKey: string | null } | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const filtering = query.trim() !== "";
  // With a filter on, "the place of the next song" is not clear, so moving is off.
  const canReorder = isOwner && !filtering;
  const shown = filtering ? state.entries.filter((entry) => matchesTrackText(state.resolved[trackKey(entry)], query)) : state.entries;

  function titleOf(entry: CollectionEntry): string {
    const track = state.resolved[trackKey(entry)]?.track;
    return track && track.kind === "track" ? track.title : "the song";
  }

  function move(entry: CollectionEntry, target: CollectionEntry) {
    const next = moveEntry(state.entries, trackKey(entry), trackKey(target));
    const place = next.findIndex((candidate) => trackKey(candidate) === trackKey(entry)) + 1;
    setAnnouncement(`Moved ${titleOf(entry)} to place ${place} of ${next.length}.`);
    onMove(entry, target);
  }

  /** The row whose middle is closest to the pointer. */
  function rowUnder(clientY: number): string | null {
    let best: string | null = null;
    let bestDistance = Infinity;
    for (const entry of state.entries) {
      const key = trackKey(entry);
      const element = rows.current.get(key);
      if (!element) continue;
      const box = element.getBoundingClientRect();
      const distance = Math.abs(clientY - (box.top + box.height / 2));
      if (distance < bestDistance) {
        best = key;
        bestDistance = distance;
      }
    }
    return best;
  }

  function startDrag(event: PointerEvent<HTMLButtonElement>, key: string) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    try {
      // Keeps the move events coming even when the pointer leaves the small handle.
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Some browsers refuse capture for a pointer that has just ended; the drag then simply does not start.
    }
    dropTarget.current = null;
    setDrag({ key, targetKey: null });
  }

  function dragOver(event: PointerEvent<HTMLButtonElement>, key: string) {
    if (drag?.key !== key) return;
    const target = rowUnder(event.clientY);
    dropTarget.current = target;
    setDrag((current) => (current && current.targetKey !== target ? { ...current, targetKey: target } : current));
    // Near the top or bottom of the screen the page scrolls so a far place can be reached.
    if (event.clientY < 90) window.scrollBy(0, -14);
    else if (event.clientY > window.innerHeight - 90) window.scrollBy(0, 14);
  }

  function drop(event: PointerEvent<HTMLButtonElement>, key: string) {
    if (drag?.key !== key) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    const targetKey = dropTarget.current;
    dropTarget.current = null;
    setDrag(null);
    if (!targetKey || targetKey === key) return;
    const entry = state.entries.find((candidate) => trackKey(candidate) === key);
    const target = state.entries.find((candidate) => trackKey(candidate) === targetKey);
    if (entry && target) move(entry, target);
  }

  function keyboardMove(event: KeyboardEvent<HTMLButtonElement>, entry: CollectionEntry) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const key = trackKey(entry);
    const index = state.entries.findIndex((candidate) => trackKey(candidate) === key);
    const target = state.entries[index + (event.key === "ArrowUp" ? -1 : 1)];
    if (!target) return;
    move(entry, target);
    // The row moves in the page; keep the keyboard where it was.
    requestAnimationFrame(() => handles.current.get(key)?.focus());
  }

  if (state.phase === "loading") {
    return (
      <ul aria-busy="true" aria-label="Loading the songs" className="space-y-2.5">
        <ResultRowSkeleton />
        <ResultRowSkeleton />
        <ResultRowSkeleton />
      </ul>
    );
  }

  if (state.phase === "failed") {
    return <ProviderNotice status="failed" message={state.failure ?? "SONORA could not load this playlist."} onRetry={onRetry} />;
  }

  if (state.entries.length === 0 && !state.nextCursor) {
    return (
      <EmptyState
        icon={<SearchX className="size-6" />}
        title="No songs in this playlist yet"
        description={isOwner ? "Add songs with the playlist button on any song in Discover, or from your Liked Songs." : "The owner has not added any songs yet."}
        action={isOwner ? <Button href="/discover">Find songs</Button> : undefined}
      />
    );
  }

  const statuses = unresolvedStatuses(state);
  const needsSpotify = statuses.has("not_connected") ? "not_connected" : statuses.has("reconnect") ? "reconnect" : null;
  const draggedIndex = drag ? state.entries.findIndex((entry) => trackKey(entry) === drag.key) : -1;

  return (
    <div className="space-y-4">
      {needsSpotify ? (
        <ProviderNotice
          status={needsSpotify}
          message={
            needsSpotify === "reconnect"
              ? "Your Spotify connection has ended. Connect Spotify again to see the Spotify songs in this playlist."
              : "Connect your Spotify account to see the details of the Spotify songs in this playlist."
          }
          connectHref={connectHref}
        />
      ) : null}
      {statuses.has("not_configured") ? (
        <ProviderNotice status="not_configured" message="YouTube is not switched on yet, so its songs show without details. They are still in the playlist." />
      ) : null}
      {statuses.has("rate_limited") || statuses.has("unavailable") ? (
        <ProviderNotice
          status={statuses.has("rate_limited") ? "rate_limited" : "unavailable"}
          message="Some songs' details could not be loaded just now. They are still in the playlist."
          onRetry={onRetryDetails}
        />
      ) : null}
      {statuses.has("not_allowed") ? (
        <ProviderNotice status="not_allowed" message="Spotify did not allow SONORA to read some songs. Your account may not be on the app's tester list." />
      ) : null}

      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      {filtering ? (
        <p className="text-sm text-ink-muted" aria-live="polite">
          {shown.length} of the {state.entries.length} songs loaded so far match “{query.trim()}”. {state.nextCursor ? "Load more songs to search the rest." : ""}
          {isOwner ? " Clear the search to move songs." : ""}
        </p>
      ) : null}

      {shown.length === 0 ? (
        <EmptyState icon={<SearchX className="size-6" />} title="No songs match" description="Try a different word, or load more songs." />
      ) : (
        <ul className="space-y-2.5">
          {shown.map((entry, index) => {
            const key = trackKey(entry);
            const title = titleOf(entry);
            const isDragged = drag?.key === key;
            const isTarget = drag !== null && drag.targetKey === key && !isDragged;
            return (
              <SavedTrackRow
                key={key}
                entry={entry}
                resolved={state.resolved[key]}
                loading={state.resolving && !state.resolved[key]}
                note={describeAdded(entry.at, state.loadedAtMs, "Added")}
                hideAddToPlaylist={isOwner}
                rowProps={{
                  ref: (element: HTMLLIElement | null) => {
                    if (element) rows.current.set(key, element);
                    else rows.current.delete(key);
                  },
                  className: cn(isDragged && "opacity-60 ring-2 ring-accent", isTarget && "outline-2 outline-dashed outline-offset-2 outline-accent"),
                }}
                leading={
                  canReorder ? (
                    <button
                      type="button"
                      ref={(element) => {
                        if (element) handles.current.set(key, element);
                        else handles.current.delete(key);
                      }}
                      aria-label={`Move ${title}: drag, or press the Up and Down arrow keys. Place ${index + 1} of ${state.entries.length}.`}
                      onPointerDown={(event) => startDrag(event, key)}
                      onPointerMove={(event) => dragOver(event, key)}
                      onPointerUp={(event) => drop(event, key)}
                      onPointerCancel={() => {
                        dropTarget.current = null;
                        setDrag(null);
                      }}
                      onKeyDown={(event) => keyboardMove(event, entry)}
                      className={cn(
                        "-ml-1 inline-flex size-9 shrink-0 touch-none items-center justify-center rounded-full text-ink-faint transition-colors hover:bg-ink/8 hover:text-ink",
                        isDragged ? "cursor-grabbing" : "cursor-grab",
                      )}
                    >
                      <GripVertical className="size-5" aria-hidden="true" />
                    </button>
                  ) : undefined
                }
                actions={
                  isOwner ? (
                    <button
                      type="button"
                      aria-label={`Remove ${title} from ${playlistName}`}
                      onClick={() => onRemove(entry)}
                      className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-ink-faint transition-colors hover:text-danger"
                    >
                      <X className="size-5" aria-hidden="true" />
                    </button>
                  ) : undefined
                }
              />
            );
          })}
        </ul>
      )}
      {draggedIndex >= 0 ? <p className="sr-only">Dragging {titleOf(state.entries[draggedIndex]!)}. Release over another song to move it there.</p> : null}

      {state.failure ? <ProviderNotice status="failed" message={state.failure} onRetry={onRetry} /> : null}

      {state.nextCursor ? (
        <Button variant="secondary" onClick={onLoadMore} disabled={state.loadingMore}>
          {state.loadingMore ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading
            </>
          ) : (
            "Load more"
          )}
        </Button>
      ) : null}
    </div>
  );
}
