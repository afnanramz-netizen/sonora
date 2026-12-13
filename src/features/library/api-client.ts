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

export async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  let body: ApiBody<T>;
  try {
    const response = await fetch(url, { signal, cache: "no-store" });
    body = (await response.json()) as ApiBody<T>;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new Problem("SONORA could not reach its server. Check your connection and try again.");
  }
  if (body.ok) return body.data;
  if (body.error.code === "unauthenticated") throw new Problem("Your session has ended. Sign in again to continue.", false, "unauthenticated");
  if (body.error.code === "rate_limited") throw new Problem("You are opening things very fast. Wait a moment, then try again.", false, "rate_limited");
  throw new Problem(body.error.message, body.error.code === "unavailable", body.error.code);
}
