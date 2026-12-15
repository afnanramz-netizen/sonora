import { NextResponse, type NextRequest } from "next/server";

import { isSameOriginRequest } from "@/lib/auth/csrf";
import { createRateLimiter } from "@/lib/music/search/rate-limit";
import { logEvent } from "@/lib/observability/log";
import { parseClientErrorReport } from "@/lib/observability/client-report";
import { recordToLogFields } from "@/lib/observability/report";

/**
 * POST /api/v1/client-error
 *
 * Where SONORA's own pages report that something broke in the browser (a page that crashed, a
 * voice or screen panel that failed, a live connection that could not open), so that it shows in the
 * host's logs instead of only in one person's console.
 *
 * It is open to visitors on purpose (a sign-in page can break too) and therefore trusts nothing:
 * only requests from SONORA's own pages are read, the body is capped at 4 KB, every field is checked
 * and scrubbed again on arrival (src/lib/observability/client-report.ts), at most 30 a minute are
 * taken from one address, one structured log line is written, and the answer is always 204 with
 * nothing in it. No cookies are read, no account is touched, and nothing is stored but the log line.
 */
const limiter = createRateLimiter({ windowMs: 60_000, max: 30, maxKeys: 2000 });
const MAX_BYTES = 4 * 1024;

const empty = () => new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request.headers, request.nextUrl.host)) return empty();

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
  const record = parseClientErrorReport(body);
  if (record) logEvent("error", "client_error", recordToLogFields(record));
  return empty();
}
