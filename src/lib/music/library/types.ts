import type { TrackResult } from "@/lib/music/search/types";
import type { LibraryProvider } from "@/lib/library/track-ref";

/**
 * Why a saved track could (or could not) be shown. The track itself is only
 * ever a stored id; its details are read live from the provider each time.
 *
 *  - ok:             details were read.
 *  - not_connected:  a Spotify track, and this member has not connected Spotify.
 *  - reconnect:      Spotify's connection ended; connect again.
 *  - not_allowed:    Spotify refused (the account is not on the app's tester list).
 *  - not_configured: a YouTube video, and the server has no YouTube key yet.
 *  - rate_limited:   the provider asked SONORA to slow down (or YouTube's daily allowance is used up).
 *  - not_found:      the provider no longer has it (removed, private or region-locked).
 *  - unavailable:    the provider did not answer properly.
 */
export type ResolveStatus =
  | "ok"
  | "not_connected"
  | "reconnect"
  | "not_allowed"
  | "not_configured"
  | "rate_limited"
  | "not_found"
  | "unavailable";

export interface ResolvedTrack {
  readonly provider: LibraryProvider;
  readonly providerId: string;
  readonly status: ResolveStatus;
  /** Present only when status is "ok". */
  readonly track: TrackResult | null;
  /** A plain sentence for any status other than "ok". */
  readonly message: string | null;
  readonly retryAfterSec: number | null;
}

/** What one provider answered for one id. */
export type LookupOutcome =
  | { readonly status: "ok"; readonly track: TrackResult }
  | { readonly status: Exclude<ResolveStatus, "ok" | "not_connected" | "not_configured">; readonly retryAfterSec?: number | null };
