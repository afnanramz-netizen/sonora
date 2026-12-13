"use client";

import { Loader2, Play, Shuffle } from "lucide-react";
import { useState } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";
import type { LibraryProvider, LikedOrder } from "@/lib/library/track-ref";
import { MAX_UPCOMING } from "@/lib/music/player/queue";

import { fetchQueueRefs, shuffled } from "../fetch-refs";
import { useSonoraPlayer } from "../player-provider";

export type PlaySource =
  | { kind: "playlist"; playlistId: string }
  | { kind: "liked"; provider: LibraryProvider | null; order: LikedOrder }
  | { kind: "recent" };

function listUrl(source: PlaySource, cursor: number | null): string {
  const page = cursor === null ? "" : `cursor=${cursor}`;
  switch (source.kind) {
    case "playlist":
      return `/api/v1/playlists/${source.playlistId}/tracks?${page}`;
    case "liked": {
      const query = new URLSearchParams({ order: source.order });
      if (source.provider) query.set("provider", source.provider);
      if (page) query.set("cursor", String(cursor));
      return `/api/v1/library/liked?${query.toString()}`;
    }
    case "recent":
      return `/api/v1/library/recent?${page}`;
  }
}

/**
 * "Play" and "Shuffle" for a whole list. It reads the list's songs (ids only),
 * puts up to 200 of them in the queue, and starts. Spotify and YouTube songs can
 * be mixed freely in one list: each plays with its own provider.
 */
export function PlayAllButtons({ source, disabled = false }: { source: PlaySource; disabled?: boolean }) {
  const player = useSonoraPlayer();
  const toast = useToast();
  const [working, setWorking] = useState<"play" | "shuffle" | null>(null);

  async function start(mode: "play" | "shuffle") {
    setWorking(mode);
    try {
      const { refs, total } = await fetchQueueRefs((cursor) => listUrl(source, cursor));
      if (refs.length === 0) {
        toast({ title: "Nothing to play yet", description: "This list has no songs.", tone: "info" });
        return;
      }
      player.playAll(mode === "shuffle" ? shuffled(refs) : refs, 0);
      if (total > MAX_UPCOMING) {
        toast({ title: `Queued the first ${refs.length} of ${total} songs`, description: "The queue holds up to 200 songs.", tone: "info" });
      }
    } catch (error) {
      toast({ title: "Could not start playing", description: error instanceof Error ? error.message : "Try again in a moment.", tone: "warning" });
    } finally {
      setWorking(null);
    }
  }

  return (
    <>
      <Button size="sm" onClick={() => void start("play")} disabled={disabled || working !== null} aria-busy={working === "play"}>
        {working === "play" ? <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : <Play className="size-4 fill-current" aria-hidden="true" />} Play
      </Button>
      <Button variant="secondary" size="sm" onClick={() => void start("shuffle")} disabled={disabled || working !== null} aria-busy={working === "shuffle"}>
        {working === "shuffle" ? <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : <Shuffle className="size-4" aria-hidden="true" />} Shuffle
      </Button>
    </>
  );
}
