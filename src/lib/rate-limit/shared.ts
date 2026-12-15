import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { RateLimiter } from "@/lib/music/search/rate-limit";

/**
 * The limits on SONORA's own web routes and actions, counted per person in the
 * DATABASE (public.api_take, migration 19), so they hold no matter how many
 * server copies the host runs. The numbers here must match the migration; a unit
 * test reads the SQL and checks.
 *
 * The small in-memory limiter in front of it is kept on purpose: it turns away
 * a runaway page without a database call, and it is the whole limit while the
 * migration has not been run yet.
 */
export const API_BUCKETS = {
  music_search: { max: 40, windowSeconds: 60 },
  library_read: { max: 120, windowSeconds: 60 },
  member_action: { max: 120, windowSeconds: 60 },
  gif_search: { max: 30, windowSeconds: 60 },
  voice_ice: { max: 30, windowSeconds: 60 },
  friend_request: { max: 10, windowSeconds: 60 },
} as const;

export type ApiBucket = keyof typeof API_BUCKETS;
export type Allowance = { readonly allowed: true } | { readonly allowed: false; readonly retryAfterSec: number };

/** What the database client must offer (so tests can pass a stand-in). */
export interface RpcClient {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ error: { code?: string; message?: string } | null }>;
}

/**
 * Takes one call from the person's allowance for `bucket`.
 *
 * Over the limit (the database says "rate_limited", code 54000) means "no". Any
 * OTHER database problem, including "the function is not there yet" before
 * migration 19 is run, falls back to the in-memory answer: a hiccup in the limiter
 * must not lock everyone out of searching or saving.
 */
export async function takeShared(
  bucket: ApiBucket,
  userId: string,
  local: RateLimiter,
  client?: RpcClient,
): Promise<Allowance> {
  const nearby = local.take(userId, Date.now());
  if (!nearby.allowed) return nearby;
  try {
    const supabase = client ?? ((await createSupabaseServerClient()) as unknown as RpcClient);
    const { error } = await supabase.rpc("api_take", { p_bucket: bucket });
    if (error?.code === "54000") return { allowed: false, retryAfterSec: API_BUCKETS[bucket].windowSeconds };
  } catch {
    // Network trouble: the in-memory limiter already said yes.
  }
  return { allowed: true };
}
