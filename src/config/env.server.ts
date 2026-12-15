/**
 * Server-only configuration: secrets live here and nowhere else.
 *
 * `import "server-only"` makes the build fail if any Client Component ever
 * imports this file, directly or indirectly. That is what keeps every secret
 * here (the cookie secret, the GIPHY and YouTube keys) out of the browser bundle.
 * The app uses no Supabase secret key at all: everything runs as the signed-in
 * person, under Row Level Security.
 */
import "server-only";

import { maxUploadBytes } from "@/lib/messaging/files";
import { readVoiceIceConfig, type VoiceIceConfig } from "@/lib/voice/ice-config";

import { parseServerEnv, type ServerEnv } from "./env.schema";

let cached: ServerEnv | undefined;

function serverEnv(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}

/**
 * Spotify sign-in (Authorization Code with PKCE). Only a client id and the
 * callback address: PKCE needs no client secret, and none is read or stored.
 * Returns null when Spotify is not set up, so the app can say so instead of failing.
 */
export function getSpotifyConfig(): { clientId: string; redirectUri: string } | null {
  const { SPOTIFY_CLIENT_ID, SPOTIFY_REDIRECT_URI } = serverEnv();
  if (!SPOTIFY_CLIENT_ID || !SPOTIFY_REDIRECT_URI) return null;
  return { clientId: SPOTIFY_CLIENT_ID, redirectUri: SPOTIFY_REDIRECT_URI };
}

/**
 * The secret that encrypts the Spotify connection cookie, or null when none is set
 * (the cookie then stays readable text, as before; an old cookie is always understood).
 */
export function getCookieSecret(): string | null {
  return serverEnv().SONORA_COOKIE_SECRET ?? null;
}

/**
 * Voice chat: STUN servers (public ones by default) and an optional TURN relay.
 * Never fails: with nothing set, voice simply has no relay.
 */
export function getVoiceIceConfig(): VoiceIceConfig {
  const env = serverEnv();
  return readVoiceIceConfig({
    VOICE_STUN_URLS: env.VOICE_STUN_URLS,
    VOICE_TURN_URLS: env.VOICE_TURN_URLS,
    VOICE_TURN_USERNAME: env.VOICE_TURN_USERNAME,
    VOICE_TURN_CREDENTIAL: env.VOICE_TURN_CREDENTIAL,
    VOICE_TURN_SECRET: env.VOICE_TURN_SECRET,
    VOICE_TURN_TTL_SECONDS: env.VOICE_TURN_TTL_SECONDS,
  });
}

/**
 * GIF search in chat uses GIPHY. The key stays on the server (a browser only ever talks to SONORA's own
 * route). Returns null when no key is set, so the GIF tab can say so instead of failing.
 */
export function getGiphyConfig(): { apiKey: string } | null {
  const { GIPHY_API_KEY } = serverEnv();
  return GIPHY_API_KEY ? { apiKey: GIPHY_API_KEY } : null;
}

/** Chat file uploads: the largest file allowed, in bytes (25 MB unless CHAT_MAX_UPLOAD_MB says otherwise; never above 50 MB). */
export function getChatConfig(): { maxUploadBytes: number } {
  return { maxUploadBytes: maxUploadBytes(serverEnv().CHAT_MAX_UPLOAD_MB) };
}

/**
 * YouTube Data API v3, used only for searching and reading public video details.
 * The key stays on the server (it is sent in a request header, never in an address).
 * Returns null when no key is set, so search can say so instead of failing.
 */
export function getYouTubeConfig(): { apiKey: string; regionCode: string } | null {
  const { YOUTUBE_API_KEY, YOUTUBE_REGION_CODE } = serverEnv();
  if (!YOUTUBE_API_KEY) return null;
  return { apiKey: YOUTUBE_API_KEY, regionCode: YOUTUBE_REGION_CODE ?? "US" };
}
