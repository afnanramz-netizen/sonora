/**
 * Turns saved track references (provider + id) back into something to show, by
 * asking the provider NOW. Used by the Library for liked and recently played
 * songs. One entry comes back for every reference asked about, in the same
 * order, so the page can always show a row (with a plain-language reason when
 * the details could not be read) and the member can still remove it.
 */
import { trackKey, type TrackRef } from "@/lib/library/track-ref";
import { lookupSpotifyTracks } from "@/lib/music/providers/spotify/lookup";
import { lookupYouTubeVideos } from "@/lib/music/providers/youtube/lookup";
import type { SpotifyAccess } from "@/lib/music/search/service";
import type { TtlCache } from "@/lib/music/search/rate-limit";
import type { TrackResult } from "@/lib/music/search/types";
import type { FetchLike } from "@/lib/music/spotify/api";

import type { LookupOutcome, ResolveStatus, ResolvedTrack } from "./types";

export interface ResolveDeps {
  /** Asked only if at least one Spotify track needs reading. */
  readonly spotifyAccess: () => Promise<SpotifyAccess>;
  readonly youtubeApiKey: string | null;
  readonly fetchImpl?: FetchLike;
  readonly youtubeCache?: TtlCache<TrackResult>;
  readonly nowMs?: number;
}

const MESSAGE: Readonly<Record<Exclude<ResolveStatus, "ok">, string>> = {
  not_connected: "Connect your Spotify account to see this song's details.",
  reconnect: "Your Spotify connection has ended. Connect Spotify again to see this song's details.",
  not_allowed: "Spotify did not allow this lookup. The account may not be on the app's tester list.",
  not_configured: "YouTube is not switched on yet, so this video's details cannot be shown.",
  rate_limited: "The provider asked SONORA to slow down. Try again in a moment.",
  not_found: "This song is no longer available from its provider.",
  unavailable: "The provider did not answer. Try again in a moment.",
};

function unresolved(ref: TrackRef, status: Exclude<ResolveStatus, "ok">, retryAfterSec: number | null = null): ResolvedTrack {
  return { provider: ref.provider, providerId: ref.providerId, status, track: null, message: MESSAGE[status], retryAfterSec };
}

function fromOutcome(ref: TrackRef, outcome: LookupOutcome | undefined): ResolvedTrack {
  if (!outcome) return unresolved(ref, "unavailable");
  if (outcome.status === "ok") {
    return { provider: ref.provider, providerId: ref.providerId, status: "ok", track: outcome.track, message: null, retryAfterSec: null };
  }
  return unresolved(ref, outcome.status, outcome.retryAfterSec ?? null);
}

export async function resolveTracks(refs: readonly TrackRef[], deps: ResolveDeps): Promise<ResolvedTrack[]> {
  const spotifyRefs = refs.filter((ref) => ref.provider === "spotify");
  const youtubeRefs = refs.filter((ref) => ref.provider === "youtube");
  const results = new Map<string, ResolvedTrack>();

  // Spotify: the member's own connection.
  if (spotifyRefs.length > 0) {
    const access = await deps.spotifyAccess();
    if (access.kind === "ok") {
      const outcomes = await lookupSpotifyTracks(access.accessToken, spotifyRefs.map((ref) => ref.providerId), deps.fetchImpl);
      for (const ref of spotifyRefs) results.set(trackKey(ref), fromOutcome(ref, outcomes.get(ref.providerId)));
    } else {
      // not_configured on the server is, for the member, the same as "Spotify is not available".
      const status = access.kind === "not_configured" ? "unavailable" : access.kind;
      for (const ref of spotifyRefs) results.set(trackKey(ref), unresolved(ref, status));
    }
  }

  // YouTube: the server's key.
  if (youtubeRefs.length > 0) {
    if (!deps.youtubeApiKey) {
      for (const ref of youtubeRefs) results.set(trackKey(ref), unresolved(ref, "not_configured"));
    } else {
      const outcomes = await lookupYouTubeVideos(deps.youtubeApiKey, youtubeRefs.map((ref) => ref.providerId), {
        fetchImpl: deps.fetchImpl,
        cache: deps.youtubeCache,
        nowMs: deps.nowMs,
      });
      for (const ref of youtubeRefs) {
        if (typeof outcomes === "string") results.set(trackKey(ref), unresolved(ref, outcomes));
        else results.set(trackKey(ref), fromOutcome(ref, outcomes.get(ref.providerId)));
      }
    }
  }

  return refs.map((ref) => results.get(trackKey(ref)) ?? unresolved(ref, "unavailable"));
}
