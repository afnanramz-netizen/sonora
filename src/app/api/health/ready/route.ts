import { connection } from "next/server";

import { getSupabasePublicConfig, isSupabaseConfigured } from "@/config/env.public";
import { logEvent } from "@/lib/observability/log";
import { createReadinessCache } from "@/lib/observability/readiness";

/**
 * GET /api/health/ready
 *
 * Says whether SONORA is ready to serve people: its database and its sign-in service answer
 * (src/lib/observability/readiness.ts). `/api/health` only says the app itself is running.
 *
 * The answer is "ready" (200) or "degraded" (503) and NOTHING else: no names of services, no
 * versions, no configuration. If something is wrong, which part is written to the server log
 * (at most once every 10 seconds). Nothing personal is read, and no sign-in is needed, so uptime
 * checks can call it.
 */
let check: ReturnType<typeof createReadinessCache> | null = null;

const answer = (status: "ready" | "degraded") =>
  Response.json({ status }, { status: status === "ready" ? 200 : 503, headers: { "Cache-Control": "no-store" } });

export async function GET() {
  // Makes sure this runs for each request, never frozen at build time.
  await connection();
  if (!isSupabaseConfigured()) return answer("degraded");
  if (!check) {
    const { url, publishableKey } = getSupabasePublicConfig();
    check = createReadinessCache({ supabaseUrl: url, publishableKey, fetch, now: Date.now });
  }
  const result = await check();
  // One yes/no field per part (a list in one field would be cut down as "text" by the logger).
  if (!result.ready) logEvent("error", "readiness_failed", { database_down: result.failed.includes("database"), auth_down: result.failed.includes("auth") });
  return answer(result.ready ? "ready" : "degraded");
}
