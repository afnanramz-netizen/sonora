import { unstable_rethrow } from "next/navigation";

import type { ActionResult } from "@/types/result";

/** What a visitor is told when the request never reached SONORA's server (the connection dropped, the server is away). */
export const UNREACHABLE_MESSAGE = "SONORA could not reach its server. Check your connection and try again.";

/**
 * Runs a server action from the browser and always comes back with an answer.
 *
 * A server action returns `{ ok: false, ... }` for the failures it expects (not allowed, not found, bad input). But if
 * the request itself fails (no connection, the server unreachable), calling the action throws instead. Left
 * uncaught, that left "working" flags on for ever, left a change shown that had not happened, or replaced the whole
 * page with the error screen. With this, that case is one more `{ ok: false }` the caller already handles: it undoes
 * what it showed early and says what happened.
 *
 * A redirect or "not found" that the action itself asked for is not a failure and is passed on untouched.
 */
export async function attempt<T>(run: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await run();
  } catch (error) {
    unstable_rethrow(error);
    return { ok: false, error: { code: "unavailable", message: UNREACHABLE_MESSAGE } };
  }
}
