/**
 * Playlist length. SONORA does not store song lengths (they are read live from
 * Spotify and YouTube), so a playlist's total is worked out from the details on
 * screen, and only when every song's length is known. Pure, so it is tested.
 */
import type { ResolvedTrack } from "@/lib/music/library/types";

/** The total length of these songs in milliseconds, or null if any length is unknown (or there are none). */
export function totalDurationMs(results: readonly (ResolvedTrack | undefined)[]): number | null {
  if (results.length === 0) return null;
  let total = 0;
  for (const result of results) {
    const track = result?.status === "ok" ? result.track : null;
    if (!track || track.kind !== "track" || !track.durationMs || track.durationMs <= 0) return null;
    total += track.durationMs;
  }
  return total;
}

/** 45 minutes -> "45 min", 4_320_000 ms -> "1 hr 12 min", 20 s -> "under 1 min". */
export function describeTotalDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return "under 1 min";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`;
}
