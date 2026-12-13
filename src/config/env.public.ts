/**
 * Browser-safe configuration. Only NEXT_PUBLIC_* variables are read here.
 *
 * Each variable is read by its full literal name on purpose: Next.js replaces
 * `process.env.NEXT_PUBLIC_X` with its value at build time, and it cannot do
 * that for dynamic lookups such as `process.env[name]`.
 */
import { parsePublicEnv, requireEnv } from "./env.schema";

export const publicEnv = parsePublicEnv({
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
});

/**
 * The Supabase address and publishable key. Despite the old function name
 * these are safe to expose: they only identify the project, and every request
 * made with them is still limited by Row Level Security. (The secret key is
 * different and lives in env.server.ts.)
 *
 * Phase 3 uses them on the SERVER only: sign-in runs in Server Actions and the
 * session lives in HttpOnly cookies, so no Supabase client runs in the browser.
 */
export function getSupabaseBrowserConfig() {
  const env = requireEnv("Supabase (browser)", {
    NEXT_PUBLIC_SUPABASE_URL: publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
  return {
    url: env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  };
}

/** Same values under a name that fits server-side use. */
export const getSupabasePublicConfig = getSupabaseBrowserConfig;

/**
 * True when both public Supabase variables are set. The app uses this to show
 * "accounts are not configured on this server" instead of crashing, and to keep
 * protected pages closed (never open) when there is no way to check a login.
 */
export function isSupabaseConfigured(): boolean {
  return Boolean(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL &&
      publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
}
