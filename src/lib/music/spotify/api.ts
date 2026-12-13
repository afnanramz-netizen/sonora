/**
 * The only calls SONORA's server makes to Spotify:
 *   1. swap a sign-in code for tokens (PKCE, no client secret),
 *   2. refresh an access token,
 *   3. read one track's name, artists and cover so the queue can show it.
 *
 * No audio is ever requested, downloaded or passed through SONORA: playback
 * happens in the member's own Spotify player, on their own account.
 *
 * `fetch` is passed in so tests can use a fake network. Secrets are never put
 * in error messages or logs.
 */
import { z } from "zod";

import { tokenResponseSchema, type SpotifyTokenResponse } from "./connection";
import { SPOTIFY_TOKEN_URL } from "./pkce";
import { SPOTIFY_TRACK_ID, externalItemUrl } from "../sources/queue-input";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type SpotifyAuthFailure =
  /** The code or refresh token is used up, expired or revoked: sign in again. */
  | "invalid_grant"
  /** The client id is wrong: a setup problem, not the member's. */
  | "invalid_client"
  /** Spotify or the network had a hiccup: try again, keep what you have. */
  | "temporary"
  | "unexpected";

export class SpotifyAuthError extends Error {
  constructor(public readonly kind: SpotifyAuthFailure) {
    super(`Spotify token request failed (${kind}).`);
    this.name = "SpotifyAuthError";
  }
}

async function postToken(body: URLSearchParams, fetchImpl: FetchLike): Promise<SpotifyTokenResponse> {
  let response: Response;
  try {
    response = await fetchImpl(SPOTIFY_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      cache: "no-store",
    });
  } catch {
    throw new SpotifyAuthError("temporary");
  }

  if (!response.ok) {
    if (response.status === 429 || response.status >= 500) throw new SpotifyAuthError("temporary");
    let code = "";
    try {
      const json = (await response.json()) as { error?: unknown };
      code = typeof json.error === "string" ? json.error : "";
    } catch {
      // no readable body
    }
    if (code === "invalid_grant") throw new SpotifyAuthError("invalid_grant");
    if (code === "invalid_client") throw new SpotifyAuthError("invalid_client");
    throw new SpotifyAuthError("unexpected");
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new SpotifyAuthError("unexpected");
  }
  const parsed = tokenResponseSchema.safeParse(json);
  if (!parsed.success) throw new SpotifyAuthError("unexpected");
  return parsed.data;
}

export function exchangeCodeForTokens(
  input: { clientId: string; redirectUri: string; code: string; verifier: string },
  fetchImpl: FetchLike = fetch,
): Promise<SpotifyTokenResponse> {
  return postToken(
    new URLSearchParams({
      grant_type: "authorization_code",
      code: input.code,
      redirect_uri: input.redirectUri,
      client_id: input.clientId,
      code_verifier: input.verifier,
    }),
    fetchImpl,
  );
}

export function refreshAccessToken(
  input: { clientId: string; refreshToken: string },
  fetchImpl: FetchLike = fetch,
): Promise<SpotifyTokenResponse> {
  return postToken(
    new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: input.refreshToken,
      client_id: input.clientId,
    }),
    fetchImpl,
  );
}

/* ---- One track, for display ---------------------------------------------- */

/** What the queue may show. Spotify requires this to be shown unaltered, with a link back. */
export interface SpotifyTrackView {
  readonly id: string;
  readonly name: string;
  readonly artists: readonly string[];
  readonly album: string | null;
  readonly imageUrl: string | null;
  readonly durationMs: number;
  readonly openUrl: string;
}

export type SpotifyTrackLookup =
  | { readonly ok: true; readonly track: SpotifyTrackView }
  | { readonly ok: false; readonly reason: "invalid_id" | "unauthorized" | "forbidden" | "not_found" | "rate_limited" | "unavailable" };

const trackSchema = z.object({
  id: z.string(),
  name: z.string().max(300),
  artists: z.array(z.object({ name: z.string().max(200) })).max(20),
  album: z
    .object({
      name: z.string().max(300),
      images: z.array(z.object({ url: z.string(), width: z.number().nullable().optional() })).max(10).default([]),
    })
    .optional(),
  duration_ms: z.number().int().nonnegative(),
});

/** The cover closest to 300 px wide, over https only, unmodified. */
export function pickImage(images: readonly { url: string; width?: number | null }[]): string | null {
  const usable = images.filter((image) => {
    try {
      return new URL(image.url).protocol === "https:";
    } catch {
      return false;
    }
  });
  usable.sort((a, b) => Math.abs((a.width ?? 640) - 300) - Math.abs((b.width ?? 640) - 300));
  return usable[0]?.url ?? null;
}

export async function fetchSpotifyTrack(
  accessToken: string,
  trackId: string,
  fetchImpl: FetchLike = fetch,
): Promise<SpotifyTrackLookup> {
  // The id goes into the address, so it must be exactly 22 letters and digits.
  if (!SPOTIFY_TRACK_ID.test(trackId)) return { ok: false, reason: "invalid_id" };

  let response: Response;
  try {
    response = await fetchImpl(`https://api.spotify.com/v1/tracks/${trackId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
  } catch {
    return { ok: false, reason: "unavailable" };
  }

  if (response.status === 401) return { ok: false, reason: "unauthorized" };
  if (response.status === 403) return { ok: false, reason: "forbidden" };
  if (response.status === 404) return { ok: false, reason: "not_found" };
  if (response.status === 429) return { ok: false, reason: "rate_limited" };
  if (!response.ok) return { ok: false, reason: "unavailable" };

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    return { ok: false, reason: "unavailable" };
  }
  const parsed = trackSchema.safeParse(json);
  const openUrl = externalItemUrl("spotify", trackId);
  if (!parsed.success || parsed.data.id !== trackId || !openUrl) return { ok: false, reason: "unavailable" };

  const { name, artists, album, duration_ms } = parsed.data;
  return {
    ok: true,
    track: {
      id: trackId,
      name,
      artists: artists.map((artist) => artist.name),
      album: album?.name ?? null,
      imageUrl: album ? pickImage(album.images) : null,
      durationMs: duration_ms,
      openUrl,
    },
  };
}
