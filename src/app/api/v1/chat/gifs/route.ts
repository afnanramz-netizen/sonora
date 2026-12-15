import { type NextRequest } from "next/server";

import { getGiphyConfig } from "@/config/env.server";
import { GIF_PAGE_SIZE, cleanGifQuery, parseGiphyPage, type GifPage } from "@/lib/messaging/gifs";
import { guardChatRequest, respond } from "@/lib/messaging/route-support";
import { createRateLimiter, createTtlCache } from "@/lib/music/search/rate-limit";
import { takeShared } from "@/lib/rate-limit/shared";
import { fail, ok } from "@/lib/utils/result";

/**
 * GIF search for the chat's GIF tab (docs/API_CONTRACTS.md):
 *   GET /api/v1/chat/gifs?q=<words>&offset=<n>     (no words = what is popular now)
 *
 * Order of checks: set up, same site, signed in, then a per-person limit (30 a minute), then the
 * words. The GIPHY key lives only here: the browser asks SONORA, SONORA asks GIPHY, and what comes
 * back is cut down to a GIF id, its size and a short title (nothing else is passed on, never an
 * address). Answers are kept for ten minutes so one popular search costs one GIPHY call, because a
 * new GIPHY key allows only 100 calls an hour for the whole app.
 */
const limiter = createRateLimiter({ windowMs: 60_000, max: 30 });
const cache = createTtlCache<GifPage>({ ttlMs: 10 * 60_000, maxEntries: 200 });

const GIPHY = "https://api.giphy.com/v1/gifs";

export async function GET(request: NextRequest) {
  const checked = await guardChatRequest(request, { changesData: true });
  if (!checked.user) return checked.response;

  const taken = await takeShared("gif_search", checked.user.id, limiter);
  if (!taken.allowed) {
    return respond(fail("rate_limited", "You're searching too fast. Wait a moment and try again."), { "Retry-After": String(taken.retryAfterSec) });
  }

  const config = getGiphyConfig();
  if (!config) return respond(fail("unavailable", "GIFs are not set up on this server yet."));

  const query = cleanGifQuery(request.nextUrl.searchParams.get("q"));
  const rawOffset = Number(request.nextUrl.searchParams.get("offset") ?? "0");
  const offset = Number.isInteger(rawOffset) && rawOffset >= 0 && rawOffset <= 400 ? rawOffset : 0;

  const key = `${query.toLowerCase()}|${offset}`;
  const known = cache.get(key, Date.now());
  if (known) return respond(ok(known));

  const url = new URL(`${GIPHY}/${query ? "search" : "trending"}`);
  url.searchParams.set("api_key", config.apiKey);
  if (query) url.searchParams.set("q", query);
  url.searchParams.set("limit", String(GIF_PAGE_SIZE));
  url.searchParams.set("offset", String(offset));
  url.searchParams.set("rating", "pg");
  url.searchParams.set("bundle", "messaging_non_clips");

  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(6000), headers: { Accept: "application/json" } });
  } catch {
    return respond(fail("unavailable", "GIFs could not be loaded. Try again in a moment."));
  }
  if (response.status === 429) return respond(fail("rate_limited", "GIFs are busy right now. Try again in a minute."), { "Retry-After": "60" });
  if (!response.ok) return respond(fail("unavailable", "GIFs could not be loaded. Try again in a moment."));

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return respond(fail("unavailable", "GIFs could not be loaded. Try again in a moment."));
  }
  const page = parseGiphyPage(body, offset);
  cache.set(key, page, Date.now());
  return respond(ok(page));
}
