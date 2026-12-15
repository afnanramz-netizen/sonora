import { NextResponse, type NextRequest } from "next/server";

import { isSupabaseConfigured } from "@/config/env.public";
import { getVoiceIceConfig } from "@/config/env.server";
import { isSameOriginRequest } from "@/lib/auth/csrf";
import { getAuthUser } from "@/lib/auth/session";
import { createRateLimiter } from "@/lib/music/search/rate-limit";
import { takeShared } from "@/lib/rate-limit/shared";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, httpStatusFor, ok } from "@/lib/utils/result";
import { uuidSchema } from "@/lib/validation/common";
import { buildIceServers } from "@/lib/voice/ice-config";
import type { ActionResult } from "@/types/result";

/** Joining voice asks once; a reconnect asks again. 30 a minute is generous and still a hard stop for abuse. */
const limiter = createRateLimiter({ windowMs: 60_000, max: 30 });

function respond<T>(result: ActionResult<T>, headers?: Record<string, string>) {
  const status = result.ok ? 200 : httpStatusFor(result.error.code);
  return NextResponse.json(result, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

/**
 * GET /api/v1/voice/ice?roomId=<room id>
 *
 * The STUN and TURN servers a browser needs to connect voice to the other people
 * in a room. Same-site requests from signed-in MEMBERS of that room, in a room
 * that is open, and nobody else: TURN credentials cost the owner bandwidth, so
 * they are not handed to strangers. TURN is configured on the server only (see
 * .env.example); with a shared secret the credentials are made fresh for each
 * request and expire. Never cached.
 */
export async function GET(request: NextRequest) {
  if (!isSupabaseConfigured()) return respond(fail("unavailable", "Accounts are not set up on this server yet."));
  if (!isSameOriginRequest(request.headers, request.nextUrl.host)) {
    return respond(fail("forbidden", "This request did not come from SONORA."));
  }
  const user = await getAuthUser();
  if (!user) return respond(fail("unauthenticated", "Your session has ended. Sign in again to continue."));

  const taken = await takeShared("voice_ice", user.id, limiter);
  if (!taken.allowed) {
    return respond(fail("rate_limited", "Too many requests. Wait a moment and try again."), { "Retry-After": String(taken.retryAfterSec) });
  }

  const roomId = uuidSchema.safeParse(request.nextUrl.searchParams.get("roomId"));
  if (!roomId.success) return respond(fail("validation_failed", "That is not a valid room."));

  // The member's own login decides: row-level security only shows them rooms they are in.
  const supabase = await createSupabaseServerClient();
  const [membership, room] = await Promise.all([
    supabase.from("room_members").select("role").eq("room_id", roomId.data).eq("user_id", user.id).maybeSingle<{ role: string }>(),
    supabase.from("rooms").select("status").eq("id", roomId.data).maybeSingle<{ status: string }>(),
  ]);
  if (!membership.data || !room.data) return respond(fail("not_found", "That room does not exist, or you are not in it."));
  if (room.data.status !== "open") return respond(fail("conflict", "This room is closed, so voice is off."));

  return respond(ok(buildIceServers(getVoiceIceConfig(), user.id, Date.now())));
}
