/**
 * What the Library and playlist screens need to talk to SONORA's own read routes
 * (/api/v1/library/*, /api/v1/playlists/*): one fetch helper that turns every
 * failure into a plain sentence, so no screen ever shows raw errors.
 */
export type ApiBody<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };

/** A problem with a sentence that is safe to show. */
export class Problem extends Error {
  constructor(
    message: string,
    /** The database update (a migration) has not been run. */
    readonly unavailable = false,
    readonly code?: string,
  ) {
    super(message);
  }
}

/** A request that has not answered in this long counts as failed, so a page never shows "loading" for ever. */
export const REQUEST_TIMEOUT_MS = 15_000;

export async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  let body: ApiBody<T>;
  // One signal for both ways a request can end early: the caller no longer wants it, or it has taken too long.
  const guard = new AbortController();
  const cancelled = () => guard.abort(signal?.reason);
  if (signal?.aborted) cancelled();
  else signal?.addEventListener("abort", cancelled, { once: true });
  let slow = false;
  const timer = setTimeout(() => {
    slow = true;
    guard.abort();
  }, REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: guard.signal, cache: "no-store" });
    body = (await response.json()) as ApiBody<T>;
  } catch (error) {
    if (slow) throw new Problem("SONORA's server is taking too long to answer. Try again in a moment.");
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new Problem("SONORA could not reach its server. Check your connection and try again.");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancelled);
  }
  if (body.ok) return body.data;
  if (body.error.code === "unauthenticated") throw new Problem("Your session has ended. Sign in again to continue.", false, "unauthenticated");
  if (body.error.code === "rate_limited") throw new Problem("You are opening things very fast. Wait a moment, then try again.", false, "rate_limited");
  throw new Problem(body.error.message, body.error.code === "unavailable", body.error.code);
}
