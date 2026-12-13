/**
 * Keeps a member's Spotify access token fresh. No cookies or environment here:
 * the route passes the current connection in and writes back whatever comes out.
 */
import { SpotifyAuthError, refreshAccessToken, type FetchLike } from "./api";
import { applyTokenResponse, needsRefresh, type SpotifyConnection } from "./connection";

export type FreshConnection =
  /** `changed` is true when a refresh happened and the cookie must be rewritten. */
  | { readonly kind: "fresh"; readonly connection: SpotifyConnection; readonly changed: boolean }
  /** Spotify no longer accepts this connection: clear it and ask the member to sign in again. */
  | { readonly kind: "reconnect" }
  /** Refresh failed for now (Spotify or network). The old token may still work for a moment. */
  | { readonly kind: "temporary"; readonly connection: SpotifyConnection | null };

export async function ensureFreshConnection(input: {
  connection: SpotifyConnection;
  clientId: string;
  nowMs: number;
  fetchImpl?: FetchLike;
}): Promise<FreshConnection> {
  const { connection, clientId, nowMs, fetchImpl } = input;
  if (!needsRefresh(connection, nowMs)) return { kind: "fresh", connection, changed: false };

  try {
    const response = await refreshAccessToken({ clientId, refreshToken: connection.refreshToken }, fetchImpl);
    const next = applyTokenResponse(connection, connection.uid, response, nowMs);
    return next ? { kind: "fresh", connection: next, changed: true } : { kind: "reconnect" };
  } catch (error) {
    if (error instanceof SpotifyAuthError) {
      if (error.kind === "invalid_grant" || error.kind === "invalid_client") return { kind: "reconnect" };
      // The old access token is still usable for a few more seconds.
      const stillValid = connection.accessExpiresAt - 5_000 > nowMs;
      return { kind: "temporary", connection: stillValid ? connection : null };
    }
    return { kind: "temporary", connection: null };
  }
}
