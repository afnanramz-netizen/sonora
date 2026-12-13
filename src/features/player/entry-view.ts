import type { TrackRef } from "@/lib/library/track-ref";
import type { ResolvedTrack } from "@/lib/music/library/types";
import { playerCapabilities } from "@/lib/music/player/capabilities";

/** What the player shows for one queue entry: only what the provider told us just now, never stored. */
export interface EntryView {
  readonly title: string;
  readonly subtitle: string | null;
  readonly album: string | null;
  readonly artworkUrl: string | null;
  readonly durationMs: number | null;
  /** Details are still being read. */
  readonly loading: boolean;
  /** A sentence about why details are missing (not connected, removed, ...), or null. */
  readonly note: string | null;
  /** The video's owner does not allow playing it outside YouTube (known from the search). */
  readonly embeddable: boolean | null;
}

export function entryView(ref: TrackRef, resolved: ResolvedTrack | undefined): EntryView {
  const label = playerCapabilities(ref.provider).label;
  const noun = ref.provider === "youtube" ? "video" : "song";
  if (resolved?.status === "ok" && resolved.track && resolved.track.kind === "track") {
    const track = resolved.track;
    return {
      title: track.title,
      subtitle: track.artists.join(", ") || track.subtitle,
      album: track.album,
      artworkUrl: track.artworkUrl,
      durationMs: track.durationMs,
      loading: false,
      note: null,
      embeddable: track.providerMeta.provider === "youtube" ? track.providerMeta.embeddable : null,
    };
  }
  return {
    title: resolved ? `${label} ${noun}` : `Loading ${label} ${noun}...`,
    subtitle: null,
    album: null,
    artworkUrl: null,
    durationMs: null,
    loading: !resolved,
    note: resolved?.message ?? null,
    embeddable: null,
  };
}
