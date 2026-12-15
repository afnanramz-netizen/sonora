/**
 * How the two Spotify cookies are written. Pure, so the rules are testable.
 *
 * Both are HttpOnly (page scripts cannot read them), SameSite=Lax, and Secure
 * on https. They follow the member's "Remember me" choice: if they chose to be
 * signed out when the browser closes, the Spotify connection goes too.
 */
import {
  SPOTIFY_CONNECTION_COOKIE,
  SPOTIFY_CONNECTION_MAX_AGE_SECONDS,
  SPOTIFY_PENDING_COOKIE,
  SPOTIFY_PENDING_MAX_AGE_SECONDS,
  serializeConnection,
  serializePending,
  type PendingSpotifyAuth,
  type SpotifyConnection,
} from "./connection";

export interface SpotifyCookie {
  readonly name: string;
  readonly value: string;
  readonly httpOnly: true;
  readonly sameSite: "lax";
  readonly secure: boolean;
  readonly path: string;
  readonly maxAge?: number;
}

export interface CookieContext {
  readonly secure: boolean;
  /** The member did not tick "Remember me". */
  readonly sessionOnly: boolean;
  /** Seals the connection cookie when set (SONORA_COOKIE_SECRET). */
  readonly secret?: string | null;
}

/** The pending cookie is only ever sent to the callback route. */
export const SPOTIFY_PENDING_PATH = "/auth/spotify";

export function connectionCookie(connection: SpotifyConnection, context: CookieContext): SpotifyCookie {
  return {
    name: SPOTIFY_CONNECTION_COOKIE,
    value: serializeConnection(connection, context.secret),
    httpOnly: true,
    sameSite: "lax",
    secure: context.secure,
    path: "/",
    ...(context.sessionOnly ? {} : { maxAge: SPOTIFY_CONNECTION_MAX_AGE_SECONDS }),
  };
}

export function pendingCookie(pending: PendingSpotifyAuth, context: CookieContext): SpotifyCookie {
  return {
    name: SPOTIFY_PENDING_COOKIE,
    value: serializePending(pending),
    httpOnly: true,
    sameSite: "lax",
    secure: context.secure,
    path: SPOTIFY_PENDING_PATH,
    maxAge: SPOTIFY_PENDING_MAX_AGE_SECONDS,
  };
}

/** A cookie that tells the browser to delete the named one. */
export function expiredCookie(name: string, path: string, context: CookieContext): SpotifyCookie {
  return { name, value: "", httpOnly: true, sameSite: "lax", secure: context.secure, path, maxAge: 0 };
}

export const expiredConnectionCookie = (context: CookieContext) =>
  expiredCookie(SPOTIFY_CONNECTION_COOKIE, "/", context);
export const expiredPendingCookie = (context: CookieContext) =>
  expiredCookie(SPOTIFY_PENDING_COOKIE, SPOTIFY_PENDING_PATH, context);
