import { NextResponse, type NextRequest } from "next/server";

import { isSupabaseConfigured } from "@/config/env.public";
import { getAdminVisitor } from "@/features/admin/guard";
import { exportCsv, type ExportRow } from "@/features/admin/users/csv";
import { filterArgs, parseUserFilters } from "@/features/admin/users/filters";
import { refuseAction } from "@/features/admin/users/gate";
import { isSameOriginRequest } from "@/lib/auth/csrf";
import { logEvent } from "@/lib/observability/log";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, httpStatusFor } from "@/lib/utils/result";
import type { ActionFailure } from "@/types/result";

/**
 * POST /api/v1/admin/users/export
 *
 * The user list as a CSV file, for the filters on the page (they arrive as form fields). Same order of checks as every
 * other protected route: set up, same-site request, signed in as an administrator whose role may export. A POST (not a
 * link) so another website cannot make an administrator's browser download or log an export. The database function does
 * the work AND writes the audit entry; at most 5,000 people per file. Only the columns that function returns are written,
 * and any cell a spreadsheet would run as a formula is made harmless (csv.ts). Nothing here can reach a password or token.
 */
const json = (failure: ActionFailure) => NextResponse.json(failure, { status: httpStatusFor(failure.error.code), headers: { "Cache-Control": "no-store" } });

export async function POST(request: NextRequest) {
  if (!isSupabaseConfigured()) return json(fail("unavailable", "Accounts are not set up on this server yet."));
  if (!isSameOriginRequest(request.headers, request.nextUrl.host)) return json(fail("forbidden", "This request did not come from SONORA."));
  const { visitor } = await getAdminVisitor();
  const refusal = refuseAction(visitor, "users.export");
  if (refusal) return json(refusal);

  const form = await request.formData().catch(() => null);
  const fields: Record<string, string> = {};
  if (form) for (const [key, value] of form.entries()) if (typeof value === "string" && key.length <= 20) fields[key] = value.slice(0, 200);
  const filters = parseUserFilters(fields, Date.now());

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_users_export", filterArgs(filters));
  if (error || !Array.isArray(data)) {
    logEvent("warn", "admin_export_failed", { code: error?.code ?? "shape" });
    return json(fail("unavailable", "The export could not be made. Try again in a moment."));
  }
  const rows = data as ExportRow[];
  const day = new Date().toISOString().slice(0, 10);
  return new NextResponse(exportCsv(rows), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="sonora-members-${day}.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Export-Rows": String(rows.length),
      "X-Export-Capped": rows.length >= 5000 ? "true" : "false",
    },
  });
}
