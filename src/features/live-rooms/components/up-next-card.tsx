"use client";

import { ListPlus, Play } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { Switch } from "@/components/ui/switch";
import { addQueueItemAction } from "@/features/live-rooms/actions";
import { loadUpNext, readAutoplay, subscribeAutoplay, writeAutoplay } from "@/features/live-rooms/up-next-client";
import { attempt } from "@/lib/actions/attempt";
import type { TrackResult } from "@/lib/music/search/types";

/** How many suggestions are listed. */
const SHOWN = 8;

/**
 * "Up next": songs related to the one playing (more from the same channel, then
 * popular music), and the switch that lets the room carry on by itself when the
 * queue runs out. The list is YouTube's data, shown as YouTube gives it.
 */
export function UpNextCard({
  roomId,
  videoId,
  queuedIds,
  canControl,
  busy,
  onPlayNow,
  onChanged,
}: {
  roomId: string;
  /** The song the suggestions follow: the one playing, or the last one added. */
  videoId: string | null;
  queuedIds: ReadonlySet<string>;
  canControl: boolean;
  busy: boolean;
  onPlayNow: (itemId: string) => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const autoplay = useSyncExternalStore(subscribeAutoplay, readAutoplay, () => true);
  const [found, setFound] = useState<{ videoId: string; items: TrackResult[]; error: string | null } | null>(null);
  const [adding, setAdding] = useState<string | null>(null);

  useEffect(() => {
    if (!videoId) return;
    let stale = false;
    loadUpNext(videoId).then(
      (items) => {
        if (!stale) setFound({ videoId, items, error: null });
      },
      (error: unknown) => {
        if (!stale) setFound({ videoId, items: [], error: error instanceof Error ? error.message : "Suggestions could not be loaded." });
      },
    );
    return () => {
      stale = true;
    };
  }, [videoId]);

  if (!videoId) return null;
  const current = found?.videoId === videoId ? found : null;
  const list = current?.items.filter((track) => !queuedIds.has(track.providerId)).slice(0, SHOWN) ?? [];

  async function add(track: TrackResult, playNow: boolean) {
    setAdding(track.providerId);
    const result = await attempt(() => addQueueItemAction({ roomId, input: track.providerId, label: null }));
    setAdding(null);
    if (!result.ok) {
      toast({ title: result.error.message, tone: "warning" });
      return;
    }
    if (playNow) onPlayNow(result.data.itemId);
    else toast({ title: `Added ${track.title} to the queue`, tone: "success" });
    onChanged();
  }

  return (
    <GlassCard as="section" padded aria-labelledby="up-next-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="up-next-heading" className="font-display text-2xl text-ink">
          Up next
        </h2>
      </div>
      <div className="mt-2">
        <Switch
          checked={autoplay}
          onCheckedChange={writeAutoplay}
          label="Autoplay"
          description="When the queue ends, the first song below is added and played. This choice is kept on this device."
        />
      </div>

      {current === null ? (
        <p className="mt-4 text-sm text-ink-muted" role="status">
          Finding songs…
        </p>
      ) : current.error ? (
        <p className="mt-4 text-sm leading-6 text-ink-muted">{current.error}</p>
      ) : list.length === 0 ? (
        <p className="mt-4 text-sm leading-6 text-ink-muted">No more suggestions for this song.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {list.map((track) => (
            <li key={track.providerId} className="flex items-center gap-3">
              {track.artworkUrl ? (
                // YouTube's own thumbnail, shown as YouTube gives it.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={track.artworkUrl} alt="" className="aspect-video w-24 shrink-0 rounded-md bg-black/40 object-cover" width={112} height={63} loading="lazy" decoding="async" />
              ) : null}
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-sm font-semibold text-ink">{track.title}</p>
                <p className="truncate text-xs text-ink-muted">{track.artists.join(", ")}</p>
              </div>
              <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
                {canControl ? (
                  <Button size="sm" variant="secondary" disabled={busy || adding !== null} onClick={() => void add(track, true)}>
                    <Play className="size-4" aria-hidden="true" /> Play<span className="sr-only"> {track.title} now</span>
                  </Button>
                ) : null}
                <Button size="sm" variant="ghost" disabled={adding !== null} onClick={() => void add(track, false)}>
                  <ListPlus className="size-4" aria-hidden="true" /> Add<span className="sr-only"> {track.title} to the queue</span>
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </GlassCard>
  );
}
