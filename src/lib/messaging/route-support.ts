import "server-only";

import { NextResponse, type NextRequest } from "next/server";

import { isSupabaseConfigured } from "@/config/env.public";
import { isSameOriginRequest } from "@/lib/auth/csrf";
import { getAuthUser } from "@/lib/auth/session";
import { reportError } from "@/lib/observability/report";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, httpStatusFor } from "@/lib/utils/result";
import type { ActionFailure, ActionResult, ErrorCode } from "@/types/result";

import { describeChatError, type ChatFailureKind } from "./errors";

/** The private Storage bucket that holds chat files. */
export const CHAT_BUCKET = "chat-media";

export type ServerSupabase = Awaited<ReturnType<typeof createSupabaseServerClient>>;

const CODE_FOR_KIND: Record<ChatFailureKind, ErrorCode> = {
  not_set_up: "unavailable",
  not_allowed: "forbidden",
  not_friends: "forbidden",
  room_closed: "conflict",
  rate_limited: "rate_limited",
  too_long: "validation_failed",
  empty: "validation_failed",
  invalid_reply: "validation_failed",
  invalid_attachment: "validation_failed",
  too_many_attachments: "validation_failed",
  file_type: "validation_failed",
  file_too_large: "validation_failed",
  too_many_pins: "conflict",
  invalid_media: "validation_failed",
  not_editable: "validation_failed",
  not_found: "not_found",
  not_signed_in: "unauthenticated",
  upload_failed: "conflict",
  network: "unavailable",
  other: "internal",
};

/** A database error as a failure the routes return (plain words, no technical text). */
export function chatFailure(error: unknown): ActionFailure {
  const failure = describeChatError(error);
  // Only the unexpected ones are reported: "not allowed", "too long", "rate limited" and the rest are normal answers.
  if (failure.kind === "other") reportError(error, "failure.chat");
  return fail(CODE_FOR_KIND[failure.kind], failure.message);
}

export function respond<T>(result: ActionResult<T>, headers: Record<string, string> = {}) {
  const status = result.ok ? 200 : httpStatusFor(result.error.code);
  return NextResponse.json(result, { status, headers: { "Cache-Control": "private, no-store", ...headers } });
}

/**
 * The order of checks every chat route runs, every time: the server is set up,
 * the request comes from a SONORA page (state-changing methods), the person is
 * signed in. Everything after that runs as the person, so the database's and
 * Storage's own rules apply on top. The secret key is never used.
 */
export async function guardChatRequest(request: NextRequest, options: { changesData: boolean }) {
  if (!isSupabaseConfigured()) {
    return { response: respond(fail("unavailable", "Accounts are not set up on this server yet.")) };
  }
  if (options.changesData && !isSameOriginRequest(request.headers, request.nextUrl.host)) {
    return { response: respond(fail("forbidden", "This request did not come from SONORA.")) };
  }
  const user = await getAuthUser();
  if (!user) {
    return { response: respond(fail("unauthenticated", "Your session has ended. Sign in again to continue.")) };
  }
  const supabase = await createSupabaseServerClient();
  return { user, supabase };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

/** Reads the first `limit` bytes of a response body, then stops downloading. */
export async function readHead(response: Response, limit: number): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < limit) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      total += value.length;
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
  const out = new Uint8Array(Math.min(total, limit));
  let offset = 0;
  for (const chunk of chunks) {
    const room = out.length - offset;
    if (room <= 0) break;
    out.set(chunk.length > room ? chunk.subarray(0, room) : chunk, offset);
    offset += Math.min(chunk.length, room);
  }
  return out;
}
