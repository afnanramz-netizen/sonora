import { NextResponse, type NextRequest } from "next/server";

import { isSupabaseConfigured } from "@/config/env.public";
import { isSameOriginRequest } from "@/lib/auth/csrf";
import { getAuthUser } from "@/lib/auth/session";
import { ROOM_ID_PATTERN } from "@/lib/rooms/invite";
import { loadRoomAccess } from "@/lib/rooms/queries";
import { fail, httpStatusFor, ok } from "@/lib/utils/result";
import type { ActionResult } from "@/types/result";

function respond<T>(result: ActionResult<T>) {
  const status = result.ok ? 200 : httpStatusFor(result.error.code);
  return NextResponse.json(result, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * GET /api/v1/rooms/<room id>/snapshot
 *
 * The whole current picture of one room: members, queue, shared playback state
 * and the server's clock. The room page uses it to catch up after a missed live
 * update and as a slow safety net. The database is the source of truth; the
 * live channel only makes updates arrive sooner.
 *
 * Members only: anyone else gets "not found", which also hides whether a
 * private room exists.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ roomId: string }> }) {
  if (!isSupabaseConfigured()) return respond(fail("unavailable", "Accounts are not set up on this server yet."));
  if (!isSameOriginRequest(request.headers, request.nextUrl.host)) {
    return respond(fail("forbidden", "This request did not come from SONORA."));
  }
  const user = await getAuthUser();
  if (!user) return respond(fail("unauthenticated", "Your session has ended. Sign in again to continue."));

  const { roomId } = await context.params;
  if (!ROOM_ID_PATTERN.test(roomId)) return respond(fail("not_found", "That room does not exist, or you are not in it."));

  const access = await loadRoomAccess(roomId, user.id);
  if (access.kind !== "member") return respond(fail("not_found", "That room does not exist, or you are not in it."));
  return respond(ok({ snapshot: access.snapshot }));
}
