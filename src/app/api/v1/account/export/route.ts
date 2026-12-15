import { NextResponse, type NextRequest } from "next/server";

import { isSupabaseConfigured } from "@/config/env.public";
import { isSameOriginRequest } from "@/lib/auth/csrf";
import { getAuthUser } from "@/lib/auth/session";
import { logEvent } from "@/lib/observability/log";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, httpStatusFor } from "@/lib/utils/result";
import type { ActionFailure } from "@/types/result";

/**
 * POST /api/v1/account/export  ("Download my data", Settings, Account)
 *
 * Returns everything SONORA holds about the signed-in person as one JSON file. The database function
 * public.export_my_data (migration 21) does the work and reads only the caller's own rows, so the
 * person is taken from the verified login and nothing the browser sends can name someone else. Same
 * order of checks as the other account routes: set up, same-site request, signed in. It is a POST
 * (not a link) so a page, a crawler or a prefetch can never trigger it, and the answer is never cached.
 * Three downloads an hour (the database enforces it).
 */
function failure(result: ActionFailure) {
  return NextResponse.json(result, { status: httpStatusFor(result.error.code), headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  if (!isSupabaseConfigured()) return failure(fail("unavailable", "Accounts are not set up on this server yet."));
  if (!isSameOriginRequest(request.headers, request.nextUrl.host)) return failure(fail("forbidden", "This request did not come from SONORA."));
  if (!(await getAuthUser())) return failure(fail("unauthenticated", "Your session has ended. Sign in again to continue."));

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("export_my_data");
  if (error) {
    const text = error.message ?? "";
    if (error.code === "PGRST202" || error.code === "42883" || text.includes("Could not find the function")) {
      return failure(fail("unavailable", "Downloading your data is not available yet on this server."));
    }
    if (text.includes("rate_limited") || error.code === "54000") {
      return failure(fail("rate_limited", "You can download your data three times an hour. Try again a little later."));
    }
    logEvent("warn", "account_export_failed", { code: error.code ?? "unknown" });
    return failure(fail("internal", "Your data could not be prepared. Try again in a moment."));
  }

  const day = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(data, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="sonora-my-data-${day}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
