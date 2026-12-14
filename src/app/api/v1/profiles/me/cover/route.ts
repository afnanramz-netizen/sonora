import { randomUUID } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { getSupabasePublicConfig, isSupabaseConfigured } from "@/config/env.public";
import { isSameOriginRequest } from "@/lib/auth/csrf";
import { getAuthUser } from "@/lib/auth/session";
import { isNotSetUp } from "@/lib/social/failures";
import {
  PROFILE_COVER_BUCKET,
  PROFILE_COVER_MAX_BYTES,
  detectProfileCoverType,
  isOwnProfileCoverPath,
  profileCoverObjectPath,
  profileCoverPublicUrl,
} from "@/lib/social/profile-cover";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, httpStatusFor, ok } from "@/lib/utils/result";
import type { ActionResult } from "@/types/result";

/**
 * Profile cover endpoint:
 *   POST    /api/v1/profiles/me/cover   multipart form with one "file" field
 *   DELETE  /api/v1/profiles/me/cover   removes the cover
 *
 * Same order of checks as the profile picture: same-site request, signed in, then
 * the file itself (its first bytes must say JPEG, PNG or WebP, at most 2 MB). The
 * file goes into the visitor's OWN folder with their own login, so Storage's Row
 * Level Security applies on top of these checks. The browser has already shrunk
 * and re-saved the picture (which drops camera metadata); the server does not
 * re-encode it.
 */

type CoverResult = ActionResult<{ coverUrl: string | null }>;

function respond(result: CoverResult) {
  const status = result.ok ? 200 : httpStatusFor(result.error.code);
  return NextResponse.json(result, { status, headers: { "Cache-Control": "no-store" } });
}

async function guard(request: NextRequest) {
  if (!isSupabaseConfigured()) return { response: respond(fail("unavailable", "Accounts are not set up on this server yet.")) };
  if (!isSameOriginRequest(request.headers, request.nextUrl.host)) {
    return { response: respond(fail("forbidden", "This request did not come from SONORA.")) };
  }
  const user = await getAuthUser();
  if (!user) return { response: respond(fail("unauthenticated", "Your session has ended. Sign in again to continue.")) };
  return { user };
}

type Db = Awaited<ReturnType<typeof createSupabaseServerClient>>;

async function currentCoverPath(supabase: Db, userId: string): Promise<{ path: string | null; setUp: boolean }> {
  const { data, error } = await supabase.from("profiles").select("cover_path").eq("id", userId).maybeSingle<{ cover_path: string | null }>();
  if (error) return { path: null, setUp: !isNotSetUp(error) };
  return { path: data?.cover_path ?? null, setUp: true };
}

const NOT_YET = "Cover pictures are not available yet on this server.";

export async function POST(request: NextRequest) {
  const checked = await guard(request);
  if (!checked.user) return checked.response;
  const { user } = checked;

  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > PROFILE_COVER_MAX_BYTES + 64 * 1024) {
    return respond(fail("validation_failed", "That picture is too large. The limit is 2 MB."));
  }

  let file: File | null = null;
  try {
    const value = (await request.formData()).get("file");
    file = value instanceof File ? value : null;
  } catch {
    return respond(fail("validation_failed", "The upload could not be read."));
  }
  if (!file || file.size === 0) return respond(fail("validation_failed", "Choose a picture to upload."));
  if (file.size > PROFILE_COVER_MAX_BYTES) return respond(fail("validation_failed", "That picture is too large. The limit is 2 MB."));

  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = detectProfileCoverType(bytes);
  if (!type) return respond(fail("validation_failed", "Use a JPEG, PNG or WebP picture."));

  const supabase = await createSupabaseServerClient();
  const previous = await currentCoverPath(supabase, user.id);
  if (!previous.setUp) return respond(fail("unavailable", NOT_YET));

  const path = profileCoverObjectPath(user.id, randomUUID(), type.ext);
  const upload = await supabase.storage.from(PROFILE_COVER_BUCKET).upload(path, bytes, {
    contentType: type.mime,
    cacheControl: "31536000", // the file name is unique, so it can be cached for a year
    upsert: false,
  });
  if (upload.error) {
    return respond(fail("unavailable", (upload.error.message ?? "").toLowerCase().includes("bucket") ? NOT_YET : "The picture could not be uploaded. Try again in a moment."));
  }

  const { error } = await supabase.from("profiles").update({ cover_path: path }).eq("id", user.id);
  if (error) {
    await supabase.storage.from(PROFILE_COVER_BUCKET).remove([path]);
    return respond(fail("internal", "The picture could not be saved. Try again in a moment."));
  }

  if (previous.path && previous.path !== path && isOwnProfileCoverPath(user.id, previous.path)) {
    await supabase.storage.from(PROFILE_COVER_BUCKET).remove([previous.path]);
  }
  return respond(ok({ coverUrl: profileCoverPublicUrl(getSupabasePublicConfig().url, path) }));
}

export async function DELETE(request: NextRequest) {
  const checked = await guard(request);
  if (!checked.user) return checked.response;
  const { user } = checked;

  const supabase = await createSupabaseServerClient();
  const previous = await currentCoverPath(supabase, user.id);
  if (!previous.setUp) return respond(fail("unavailable", NOT_YET));

  const { error } = await supabase.from("profiles").update({ cover_path: null }).eq("id", user.id);
  if (error) return respond(fail("internal", "The cover could not be removed. Try again in a moment."));
  if (previous.path && isOwnProfileCoverPath(user.id, previous.path)) {
    await supabase.storage.from(PROFILE_COVER_BUCKET).remove([previous.path]);
  }
  return respond(ok({ coverUrl: null }));
}
