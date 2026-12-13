import "server-only";

import { createRateLimiter } from "@/lib/music/search/rate-limit";
import { fail } from "@/lib/utils/result";
import type { ActionFailure } from "@/types/result";

/**
 * Friend requests are asked for by username, so a script could try usernames to
 * learn which exist. Ten requests a minute per person is plenty for real use and
 * slows that down; the database also caps pending requests at 50 per person.
 */
const requestLimiter = createRateLimiter({ windowMs: 60_000, max: 10 });

export function checkFriendRequestAllowance(userId: string): ActionFailure | null {
  const taken = requestLimiter.take(userId, Date.now());
  return taken.allowed ? null : fail("rate_limited", "You are sending friend requests very fast. Wait a moment and try again.");
}
