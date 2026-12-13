/**
 * Server-only configuration: secrets live here and nowhere else.
 *
 * `import "server-only"` makes the build fail if any Client Component ever
 * imports this file, directly or indirectly. That is what keeps the Supabase
 * secret key, the LiveKit API secret and the music provider secret out of the
 * browser bundle.
 */
import "server-only";

import { publicEnv } from "./env.public";
import { parseServerEnv, requireEnv, type ServerEnv } from "./env.schema";

let cached: ServerEnv | undefined;

function serverEnv(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}

/** Supabase with the secret key. Bypasses Row Level Security: use sparingly. */
export function getSupabaseAdminConfig() {
  const env = requireEnv("Supabase (server)", {
    NEXT_PUBLIC_SUPABASE_URL: publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_SECRET_KEY: serverEnv().SUPABASE_SECRET_KEY,
  });
  return {
    url: env.NEXT_PUBLIC_SUPABASE_URL,
    secretKey: env.SUPABASE_SECRET_KEY,
  };
}

/** LiveKit credentials, used to sign access tokens (Phase 8). */
export function getLiveKitConfig() {
  const env = requireEnv("LiveKit", {
    LIVEKIT_URL: serverEnv().LIVEKIT_URL,
    LIVEKIT_API_KEY: serverEnv().LIVEKIT_API_KEY,
    LIVEKIT_API_SECRET: serverEnv().LIVEKIT_API_SECRET,
  });
  return {
    url: env.LIVEKIT_URL,
    apiKey: env.LIVEKIT_API_KEY,
    apiSecret: env.LIVEKIT_API_SECRET,
  };
}

/** Credentials for the licensed music provider (Phase 10, provider not chosen). */
export function getMusicProviderConfig() {
  const env = requireEnv("Music provider", {
    MUSIC_PROVIDER_CLIENT_ID: serverEnv().MUSIC_PROVIDER_CLIENT_ID,
    MUSIC_PROVIDER_CLIENT_SECRET: serverEnv().MUSIC_PROVIDER_CLIENT_SECRET,
  });
  return {
    clientId: env.MUSIC_PROVIDER_CLIENT_ID,
    clientSecret: env.MUSIC_PROVIDER_CLIENT_SECRET,
  };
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
 * YouTube Data API v3, used only for searching and reading public video details.
 * The key stays on the server (it is sent in a request header, never in an address).
 * Returns null when no key is set, so search can say so instead of failing.
 */
export function getYouTubeConfig(): { apiKey: string; regionCode: string } | null {
  const { YOUTUBE_API_KEY, YOUTUBE_REGION_CODE } = serverEnv();
  if (!YOUTUBE_API_KEY) return null;
  return { apiKey: YOUTUBE_API_KEY, regionCode: YOUTUBE_REGION_CODE ?? "US" };
}
