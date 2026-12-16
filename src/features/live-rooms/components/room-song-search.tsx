"use client";

import { Check, ExternalLink, Loader2, Plus } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { Modal } from "@/components/ui/modal";
import { SearchBar } from "@/components/ui/search-bar";
import { ProviderNotice } from "@/features/music-search/components/provider-notice";
import { useDebouncedValue } from "@/features/music-search/use-debounced-value";
import { useMusicSearch } from "@/features/music-search/use-music-search";
import { addSongsToRoomAction } from "@/features/live-rooms/actions";
import { formatDuration } from "@/lib/format";
import { MAX_QUERY_LENGTH, MIN_QUERY_LENGTH, normalizeQuery } from "@/lib/music/search/query";
import type { TrackResult } from "@/lib/music/search/types";
import { getSourceCapabilities } from "@/lib/music/sources/capabilities";
import { describeAdded } from "@/lib/rooms/add-songs";
import { attempt } from "@/lib/actions/attempt";

/**
 * "Find songs" inside a room: a search that only looks in the room's own music
 * source, so every result can actually go on this room's queue. Nothing is
 * played here and nothing but the provider and the song's id is saved when a
 * song is added. A YouTube video whose owner does not allow it outside YouTube
 * cannot be added to a YouTube room (its player could not show it).
 */
export function RoomSongSearch({
  open,
  onClose,
  roomId,
  source,
  queuedIds,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  roomId: string;
  source: "spotify" | "youtube";
  /** Provider ids already on the room's queue. */
  queuedIds: ReadonlySet<string>;
  onChanged: () => void;
}) {
  const label = getSourceCapabilities(source).label;
  return (
    <Modal open={open} onClose={onClose} title={`Find ${label} songs`} description={`Search ${label} and add songs to this room's queue.`} size="lg">
      {/* Built only while open, so closing the dialog forgets the search and cancels what is on its way. */}
      {open ? <SearchBody roomId={roomId} source={source} queuedIds={queuedIds} onChanged={onChanged} /> : null}
    </Modal>
  );
}

function SearchBody({
  roomId,
  source,
  queuedIds,
  onChanged,
}: {
  roomId: string;
  source: "spotify" | "youtube";
  queuedIds: ReadonlySet<string>;
  onChanged: () => void;
}) {
  const label = getSourceCapabilities(source).label;
  const wrapRef = useRef<HTMLDivElement>(null);
  const [text, setText] = useState("");
  const query = normalizeQuery(useDebouncedValue(text, 350)).slice(0, MAX_QUERY_LENGTH);
  const { state, active, loadMore, retry } = useMusicSearch({ query, type: "track", filter: source });
  const section = state.sections[source];
  const page = section.page;

  const [addedHere, setAddedHere] = useState<ReadonlySet<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  // Said inside the dialog: a message on the page behind it would be hidden by the dialog.
  const [notice, setNotice] = useState<{ tone: "danger" | "info"; text: string } | null>(null);
  const [pending, startWork] = useTransition();

  // A dialog puts focus on its first control (the close button). Typing is the point of this one, so
  // move focus to the search box once the dialog has opened.
  useEffect(() => {
    const timer = window.setTimeout(() => wrapRef.current?.querySelector("input")?.focus(), 60);
    return () => window.clearTimeout(timer);
  }, []);

  function add(track: TrackResult) {
    setBusyId(track.providerId);
    setNotice(null);
    startWork(async () => {
      const result = await attempt(() => addSongsToRoomAction({ roomId, refs: [{ provider: source, providerId: track.providerId }] }));
      setBusyId(null);
      if (!result.ok) {
        setNotice({ tone: "danger", text: result.error.message });
        return;
      }
      if (result.data.added > 0 || result.data.alreadyThere > 0) setAddedHere((current) => new Set([...current, track.providerId]));
      const text =
        result.data.added > 0
          ? `Added “${track.title}” to the queue.`
          : result.data.alreadyThere > 0
            ? `“${track.title}” is already in the queue.`
            : describeAdded("this room", result.data);
      setNotice({ tone: result.data.notAdded > 0 ? "danger" : "info", text });
      onChanged();
    });
  }

  const tracks = section.items.filter((item): item is TrackResult => item.kind === "track");

  return (
    <div ref={wrapRef} className="space-y-4">
      <SearchBar value={text} onChange={setText} placeholder={`Search ${label} for a song…`} label={`Search ${label} for a song`} />

      {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}

      {!active ? (
        <p className="text-sm text-ink-muted">
          Type at least {MIN_QUERY_LENGTH} letters. {source === "youtube" ? "YouTube allows only a limited number of searches a day, so results may stop for a while." : "You search with your own Spotify connection."}
        </p>
      ) : section.phase === "loading" || section.phase === "idle" ? (
        <ul aria-busy="true" aria-label="Searching" className="space-y-2">
          {[0, 1, 2].map((n) => (
            <li key={n} className="h-16 animate-pulse rounded-control bg-ink/10" />
          ))}
        </ul>
      ) : section.failure && tracks.length === 0 ? (
        <ProviderNotice status="failed" message={section.failure} onRetry={() => retry(source)} />
      ) : page && page.status !== "ok" ? (
        <ProviderNotice
          status={page.status}
          message={page.message ?? "No results."}
          connectHref={source === "spotify" ? `/auth/spotify/start?next=${encodeURIComponent(`/rooms/${roomId}`)}` : undefined}
          onRetry={page.status === "rate_limited" || page.status === "unavailable" ? () => retry(source) : undefined}
        />
      ) : tracks.length === 0 ? (
        <p role="status" className="glass rounded-card p-4 text-sm text-ink-muted">
          {label} has no songs matching &ldquo;{query}&rdquo;.
        </p>
      ) : (
        <>
          <ul className="-mr-2 max-h-[50vh] space-y-2 overflow-y-auto pr-2">
            {tracks.map((track) => {
              const queued = queuedIds.has(track.providerId) || addedHere.has(track.providerId);
              const blocked = source === "youtube" && track.playback === "external_only";
              const subtitle = [track.artists.join(", "), track.album].filter(Boolean).join(" · ");
              return (
                <li key={track.providerId} className="glass flex items-center gap-3 rounded-control p-2.5">
                  {track.artworkUrl ? (
                    // The provider's own image, shown as it was given (not cropped or recoloured).
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={track.artworkUrl}
                      alt=""
                      className={source === "youtube" ? "aspect-video w-20 shrink-0 rounded-md bg-black/40" : "size-12 shrink-0 rounded-md"}
                      width={source === "youtube" ? 80 : 48}
                      height={source === "youtube" ? 45 : 48}
                      loading="lazy"
                      decoding="async"
                    />
                  ) : null}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">{track.title}</p>
                    {subtitle || track.subtitle ? <p className="truncate text-xs text-ink-muted">{subtitle || track.subtitle}</p> : null}
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-faint">
                      <span>{label}</span>
                      {track.durationMs ? <span className="tabular-nums">{formatDuration(track.durationMs / 1000)}</span> : null}
                      {track.externalUrl ? (
                        <a href={track.externalUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold underline-offset-2 hover:text-ink hover:underline">
                          {source === "spotify" ? "Open in Spotify" : "Watch on YouTube"} <ExternalLink className="size-3" aria-hidden="true" />
                        </a>
                      ) : null}
                    </p>
                    {blocked ? (
                      <p className="mt-1 text-xs leading-5 text-ink-muted">Its owner does not allow it to play outside YouTube, so it cannot go on this room&apos;s queue.</p>
                    ) : null}
                  </div>
                  {queued ? (
                    <span className="inline-flex h-10 shrink-0 items-center gap-1.5 px-2 text-[13px] font-semibold text-success">
                      <Check className="size-4" aria-hidden="true" /> In the queue
                    </span>
                  ) : (
                    <Button variant="secondary" size="sm" onClick={() => add(track)} disabled={pending || blocked} aria-label={`Add ${track.title} to the queue`}>
                      {busyId === track.providerId ? <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : <Plus className="size-4" aria-hidden="true" />}
                      Add
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          {section.nextCursor ? (
            <Button variant="secondary" size="sm" onClick={() => loadMore(source)} disabled={section.loadingMore}>
              {section.loadingMore ? "Loading…" : "Load more"}
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}
