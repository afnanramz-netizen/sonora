import "server-only";

import { isSupabaseConfigured } from "@/config/env.public";
import { getAuthUser } from "@/lib/auth/session";
import { createRateLimiter } from "@/lib/music/search/rate-limit";
import { takeShared } from "@/lib/rate-limit/shared";
import { fail } from "@/lib/utils/result";
import type { ActionFailure } from "@/types/result";

/** Enough for fast clicking, small enough that a script cannot churn the tables. Shared by library and playlist actions. */
const writeLimiter = createRateLimiter({ windowMs: 60_000, max: 120 });

/**
 * Who is changing something: the setup check, the signed-in member (checked here,
 * never trusted from the browser) and the write allowance. Every Server Action
 * that saves library or playlist data starts with this.
 */
export async function requireMember(): Promise<{ userId: string } | { failure: ActionFailure }> {
  if (!isSupabaseConfigured()) return { failure: fail("unavailable", "Accounts are not set up on this server yet.") };
  const user = await getAuthUser();
  if (!user) return { failure: fail("unauthenticated", "Your session has ended. Sign in again to continue.") };
  const taken = await takeShared("member_action", user.id, writeLimiter);
  if (!taken.allowed) return { failure: fail("rate_limited", "You are saving very fast. Wait a moment and try again.") };
  return { userId: user.id };
}
