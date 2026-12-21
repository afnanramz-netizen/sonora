import { attemptWithin } from "@/lib/actions/attempt";

import type { Loaded } from "./types";

/** How long the Overview waits for the Control Room's server before saying so (a hung connection must never leave a spinner on). */
export const ASK_TIMEOUT_MS = 20_000;

/**
 * Calls one of the Overview's server actions from the browser and always comes back with an answer: the action's own
 * `Loaded` result, or a plain "could not be reached" / "did not answer in time" reason. Built on the same `attemptWithin`
 * every other page uses for server actions.
 */
export async function askWithin<T>(run: () => Promise<Loaded<T>>, timeoutMs: number = ASK_TIMEOUT_MS): Promise<Loaded<T>> {
  const answer = await attemptWithin<Loaded<T>>(timeoutMs, async () => ({ ok: true, data: await run() }));
  return answer.ok ? answer.data : { ok: false, reason: answer.error.message };
}
