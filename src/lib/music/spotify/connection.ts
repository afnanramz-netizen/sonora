/**
 * What SONORA remembers about a member's Spotify connection, and for how long.
 *
 * It lives in an HttpOnly cookie in the member's own browser, never in
 * SONORA's database and never where page scripts can read it. Because nothing
 * is stored on SONORA's side, "disconnect" really removes it, which is what
 * Spotify's terms ask for. The cookie names the SONORA account it belongs to,
 * so a second person using the same browser can never inherit it.
 *
 * Pure functions: no cookies, clocks or network here.
 */
import { z } from "zod";

import { isSealed, openCookie, sealCookie } from "./seal";

export const SPOTIFY_CONNECTION_COOKIE = "sonora-spotify";
export const SPOTIFY_PENDING_COOKIE = "sonora-spotify-auth";

/** Spotify refresh tokens last about 180 days from the first approval. */
export const SPOTIFY_CONNECTION_MAX_AGE_SECONDS = 180 * 24 * 60 * 60;
/** A sign-in attempt must finish within ten minutes. */
export const SPOTIFY_PENDING_MAX_AGE_SECONDS = 10 * 60;

export interface SpotifyConnection {
  readonly v: 1;
  /** The SONORA account this belongs to. */
  readonly uid: string;
  readonly accessToken: string;
  /** When the access token stops working, in epoch ms. */
  readonly accessExpiresAt: number;
  readonly refreshToken: string;
  readonly scope: string;
  /** When the member first approved, in epoch ms. Refresh does not move it. */
  readonly connectedAt: number;
}

const connectionSchema = z.object({
  v: z.literal(1),
  uid: z.uuid(),
  accessToken: z.string().min(10).max(2048),
  accessExpiresAt: z.number().int().positive(),
  refreshToken: z.string().min(10).max(2048),
  scope: z.string().max(512),
  connectedAt: z.number().int().positive(),
});

export const tokenResponseSchema = z.object({
  access_token: z.string().min(10).max(2048),
  token_type: z.string().optional(),
  scope: z.string().max(512).optional(),
  expires_in: z.number().int().positive(),
  // Spotify does not always send a new one on refresh.
  refresh_token: z.string().min(10).max(2048).optional(),
});
export type SpotifyTokenResponse = z.infer<typeof tokenResponseSchema>;

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function decode(raw: string | undefined): unknown {
  if (!raw || raw.length > 4096) return null;
  try {
    return JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

/**
 * The cookie value. With a secret it is sealed (encrypted and tamper-proof); without
 * one it is the readable form used before Phase 11.
 */
export function serializeConnection(connection: SpotifyConnection, secret?: string | null): string {
  const plain = JSON.stringify(connection);
  return secret ? sealCookie(plain, secret) : encode(connection);
}

/**
 * The connection, only if it is well-formed AND belongs to this account. A sealed cookie
 * needs the secret (without it, or with a changed one, it simply reads as "not connected").
 * A readable cookie from before sealing is always understood, and is sealed the next time
 * it is refreshed.
 */
export function parseConnection(raw: string | undefined, userId: string, secret?: string | null): SpotifyConnection | null {
  let value: unknown;
  if (isSealed(raw)) {
    const opened = secret && raw ? openCookie(raw, secret) : null;
    try {
      value = opened ? JSON.parse(opened) : null;
    } catch {
      value = null;
    }
  } else {
    value = decode(raw);
  }
  const parsed = connectionSchema.safeParse(value);
  if (!parsed.success || parsed.data.uid !== userId) return null;
  return parsed.data;
}

/** True when the access token is gone or about to be (a minute of margin). */
export function needsRefresh(connection: SpotifyConnection, nowMs: number, marginMs = 60_000): boolean {
  return connection.accessExpiresAt - marginMs <= nowMs;
}

/**
 * Builds the connection from Spotify's answer. A refresh answer may leave out
 * the refresh token: then the old one stays valid and is kept. If it sends a
 * new one, the old one stops working, so the new one replaces it.
 */
export function applyTokenResponse(
  previous: SpotifyConnection | null,
  userId: string,
  response: SpotifyTokenResponse,
  nowMs: number,
): SpotifyConnection | null {
  const refreshToken = response.refresh_token ?? previous?.refreshToken;
  if (!refreshToken) return null;
  return {
    v: 1,
    uid: userId,
    accessToken: response.access_token,
    accessExpiresAt: nowMs + response.expires_in * 1000,
    refreshToken,
    scope: response.scope ?? previous?.scope ?? "",
    connectedAt: previous?.connectedAt ?? nowMs,
  };
}

/* ---- A sign-in attempt in progress --------------------------------------- */

export interface PendingSpotifyAuth {
  readonly v: 1;
  readonly uid: string;
  readonly state: string;
  readonly verifier: string;
  /** Where to send the member afterwards: a same-site path. */
  readonly next: string;
  readonly createdAt: number;
}

const pendingSchema = z.object({
  v: z.literal(1),
  uid: z.uuid(),
  state: z.string().min(20).max(128),
  verifier: z.string().min(43).max(128),
  next: z.string().max(512),
  createdAt: z.number().int().positive(),
});

export function serializePending(pending: PendingSpotifyAuth): string {
  return encode(pending);
}

export function parsePending(raw: string | undefined, nowMs: number): PendingSpotifyAuth | null {
  const parsed = pendingSchema.safeParse(decode(raw));
  if (!parsed.success) return null;
  const age = nowMs - parsed.data.createdAt;
  if (age < 0 || age > SPOTIFY_PENDING_MAX_AGE_SECONDS * 1000) return null;
  return parsed.data;
}
