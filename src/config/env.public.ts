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

/** What the browser needs to talk to Supabase (used from Phase 3 onwards). */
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
