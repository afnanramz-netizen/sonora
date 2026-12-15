import { NextResponse, type NextRequest } from "next/server";

import { createRateLimiter } from "@/lib/music/search/rate-limit";
import { summarizeCspReports } from "@/lib/security/csp";

/**
 * POST /api/v1/csp-report
 *
 * Where browsers send "I would have blocked this" notes while SONORA's
 * Content-Security-Policy is in report-only mode (src/lib/security/csp.ts).
 * Nobody signs in to send one, so the route trusts nothing: the body is capped at
 * 8 KB, read as JSON, cut down to four harmless fields (the rule, the ORIGIN that
 * was blocked, the page path, report or enforce), written as one log line, and
 * answered 204 whatever happened. Cookies, addresses with query strings, code
 * samples and the policy text are never kept. A small per-address limit stops
 * someone from filling the logs.
 */
const limiter = createRateLimiter({ windowMs: 60_000, max: 60, maxKeys: 2000 });
const MAX_BYTES = 8 * 1024;

const empty = () => new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });

export async function POST(request: NextRequest) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (!limiter.take(forwarded.slice(0, 64), Date.now()).allowed) return empty();

  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BYTES) return empty();

  let text = "";
  try {
    text = await request.text();
  } catch {
    return empty();
  }
  if (text.length === 0 || text.length > MAX_BYTES) return empty();

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return empty();
  }
  for (const violation of summarizeCspReports(body)) {
    console.warn(JSON.stringify({ event: "csp_violation", ...violation }));
  }
  return empty();
}
