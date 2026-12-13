import { randomUUID } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { getSupabasePublicConfig, isSupabaseConfigured } from "@/config/env.public";
import { isSameOriginRequest } from "@/lib/auth/csrf";
import { getAuthUser } from "@/lib/auth/session";
import { COVER_BUCKET, COVER_MAX_BYTES, coverObjectPath, coverPublicUrl, detectCoverImageType, isRoomCoverPath } from "@/lib/rooms/cover";
import { ROOM_ID_PATTERN } from "@/lib/rooms/invite";
import { roomFailure } from "@/lib/rooms/failures";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, httpStatusFor, ok } from "@/lib/utils/result";
import type { ActionResult } from "@/types/result";

/**
 * Room cover picture endpoint:
 *   POST    /api/v1/rooms/<room id>/cover   multipart form with one "file" field
 *   DELETE  /api/v1/rooms/<room id>/cover   removes the picture
 *
 * Order of checks, every time: same-site request, signed in, a real room id, then
 * the file itself (its first bytes must say JPEG, PNG or WebP, at most 2 MB). The
 * picture is stored in the ROOM's folder with the member's own login, so Storage's
 * Row Level Security makes it host-only on top of these checks, and the room row
 * only accepts a path inside its own folder. The file name is random.
 *
 * What is NOT done here: the server does not re-encode the image. The browser
 * shrinks and re-saves it before uploading; the bucket enforces the same type and
 * size limits again.
 */

function respond(result: ActionResult<{ coverUrl: string | null }>) {
  const status = result.ok ? 200 : httpStatusFor(result.error.code);
  return NextResponse.json(result, { status, headers: { "Cache-Control": "no-store" } });
}

async function guard(request: NextRequest, roomId: string) {
  if (!isSupabaseConfigured()) return { response: respond(fail("unavailable", "Accounts are not set up on this server yet.")) };
  if (!isSameOriginRequest(request.headers, request.nextUrl.host)) {
    return { response: respond(fail("forbidden", "This request did not come from SONORA.")) };
  }
  const user = await getAuthUser();
  if (!user) return { response: respond(fail("unauthenticated", "Your session has ended. Sign in again to continue.")) };
  if (!ROOM_ID_PATTERN.test(roomId)) return { response: respond(fail("not_found", "That room does not exist, or you are not in it.")) };
  return { user };
}

type Supabase = Awaited<ReturnType<typeof createSupabaseServerClient>>;

async function currentCoverPath(supabase: Supabase, roomId: string): Promise<string | null> {
  const { data } = await supabase.from("rooms").select("cover_path").eq("id", roomId).maybeSingle<{ cover_path: string | null }>();
  return data?.cover_path ?? null;
}

export async function POST(request: NextRequest, context: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await context.params;
  const checked = await guard(request, roomId);
  if (!checked.user) return checked.response;

  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > COVER_MAX_BYTES + 64 * 1024) return respond(fail("validation_failed", "That picture is too large. The limit is 2 MB."));

  let file: File | null = null;
  try {
    const form = await request.formData();
    const value = form.get("file");
    file = value instanceof File ? value : null;
  } catch {
    return respond(fail("validation_failed", "The upload could not be read."));
  }
  if (!file || file.size === 0) return respond(fail("validation_failed", "Choose a picture to upload."));
  if (file.size > COVER_MAX_BYTES) return respond(fail("validation_failed", "That picture is too large. The limit is 2 MB."));

  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = detectCoverImageType(bytes);
  if (!type) return respond(fail("validation_failed", "Use a JPEG, PNG or WebP picture."));

  const supabase = await createSupabaseServerClient();
  // Only members can read the room at all; a stranger (or a private room's non-member) gets "not found".
  const { data: room } = await supabase.from("rooms").select("id").eq("id", roomId).maybeSingle<{ id: string }>();
  if (!room) return respond(fail("not_found", "That room does not exist, or you are not in it."));

  const previousPath = await currentCoverPath(supabase, roomId);
  const path = coverObjectPath(roomId, randomUUID(), type.ext);

  const upload = await supabase.storage.from(COVER_BUCKET).upload(path, bytes, {
    contentType: type.mime,
    cacheControl: "31536000", // the name is unique, so it can be cached for a year
    upsert: false,
  });
  if (upload.error) return respond(fail("forbidden", "Only the host can change the room's picture."));

  const { data, error } = await supabase.from("rooms").update({ cover_path: path }).eq("id", roomId).select("cover_path").maybeSingle<{ cover_path: string | null }>();
  if (error || !data) {
    // Do not leave an orphaned file behind.
    await supabase.storage.from(COVER_BUCKET).remove([path]);
    if (error) return respond(roomFailure(error, "The picture could not be saved. Try again in a moment."));
    return respond(fail("forbidden", "Only the host can change the room's picture."));
  }

  if (previousPath && previousPath !== path && isRoomCoverPath(roomId, previousPath)) {
    await supabase.storage.from(COVER_BUCKET).remove([previousPath]);
  }
  const { url } = getSupabasePublicConfig();
  return respond(ok({ coverUrl: coverPublicUrl(url, path) }));
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await context.params;
  const checked = await guard(request, roomId);
  if (!checked.user) return checked.response;

  const supabase = await createSupabaseServerClient();
  const previousPath = await currentCoverPath(supabase, roomId);

  const { data, error } = await supabase.from("rooms").update({ cover_path: null }).eq("id", roomId).select("id").maybeSingle<{ id: string }>();
  if (error) return respond(roomFailure(error, "The picture could not be removed. Try again in a moment."));
  if (!data) return respond(fail("forbidden", "Only the host can change the room's picture."));

  if (previousPath && isRoomCoverPath(roomId, previousPath)) {
    await supabase.storage.from(COVER_BUCKET).remove([previousPath]);
  }
  return respond(ok({ coverUrl: null }));
}
