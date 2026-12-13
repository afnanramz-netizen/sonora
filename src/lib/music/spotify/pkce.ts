/**
 * Spotify sign-in with Authorization Code + PKCE (docs/MUSIC_SOURCES.md).
 *
 * PKCE proves that the browser that STARTED the sign-in is the one that
 * FINISHES it, without any client secret: SONORA makes a random "verifier",
 * sends only its SHA-256 fingerprint ("challenge") to Spotify, and shows the
 * verifier itself only when swapping the returned code for tokens. A new
 * verifier and a new `state` are made for every attempt.
 *
 * Pure functions (Node's crypto only), so the rules can be unit tested.
 */
import { createHash, randomBytes } from "node:crypto";

export const SPOTIFY_AUTHORIZE_URL = "https://accounts.spotify.com/authorize";
export const SPOTIFY_TOKEN_URL = "https://accounts.spotify.com/api/token";
export const SPOTIFY_CALLBACK_PATH = "/auth/spotify/callback";

/**
 * The smallest set that does the job:
 *  - streaming: lets the Spotify player run in the member's own browser (Premium only);
 *  - user-modify-playback-state: lets SONORA ask Spotify to play one track on that player.
 * No profile, email, library or listening-history access is requested.
 */
export const SPOTIFY_SCOPES = ["streaming", "user-modify-playback-state"] as const;

function base64Url(buffer: Buffer): string {
  return buffer.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 86 random URL-safe characters (Spotify allows 43 to 128). */
export function generateCodeVerifier(): string {
  return base64Url(randomBytes(64));
}

/** SHA-256 of the verifier, base64url without padding (the "S256" method). */
export function codeChallengeFor(verifier: string): string {
  return base64Url(createHash("sha256").update(verifier).digest());
}

/** An unguessable value that must come back unchanged on the redirect. */
export function generateState(): string {
  return base64Url(randomBytes(32));
}

export function buildAuthorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  scopes?: readonly string[];
}): string {
  const url = new URL(SPOTIFY_AUTHORIZE_URL);
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("state", input.state);
  url.searchParams.set("scope", (input.scopes ?? SPOTIFY_SCOPES).join(" "));
  return url.toString();
}

export type RedirectUriCheck =
  | { readonly ok: true; readonly uri: string }
  | { readonly ok: false; readonly message: string };

/**
 * Spotify's rules for a redirect address: https, or http on a loopback IP with
 * a port ("localhost" is refused). SONORA adds one more: the path must be its
 * own callback route, so a typo in the setting is caught at once.
 */
export function checkSpotifyRedirectUri(raw: string): RedirectUriCheck {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, message: "SPOTIFY_REDIRECT_URI is not a valid address." };
  }
  const isLoopback = url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  if (url.protocol === "http:") {
    if (url.hostname === "localhost") {
      return { ok: false, message: 'Spotify does not accept "localhost". Use 127.0.0.1 instead.' };
    }
    if (!isLoopback) {
      return { ok: false, message: "Spotify only accepts http on 127.0.0.1 or [::1]. Use https otherwise." };
    }
    if (url.port === "") {
      return { ok: false, message: "A 127.0.0.1 address needs a port, for example :3000." };
    }
  } else if (url.protocol !== "https:") {
    return { ok: false, message: "The redirect address must start with https:// (or http://127.0.0.1:<port>)." };
  }
  if (url.pathname !== SPOTIFY_CALLBACK_PATH) {
    return { ok: false, message: `The redirect address must end with ${SPOTIFY_CALLBACK_PATH} (no trailing slash).` };
  }
  if (url.search !== "" || url.hash !== "") {
    return { ok: false, message: "The redirect address must not contain a query or a fragment." };
  }
  return { ok: true, uri: url.toString() };
}
