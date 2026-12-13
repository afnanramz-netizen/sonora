import { randomUUID } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { getSupabasePublicConfig, isSupabaseConfigured } from "@/config/env.public";
import { isSameOriginRequest } from "@/lib/auth/csrf";
import { getAuthUser } from "@/lib/auth/session";
import {
  AVATAR_MAX_BYTES,
  avatarObjectPath,
  detectAvatarImageType,
  isOwnAvatarPath,
} from "@/lib/profiles/image";
import { AVATAR_BUCKET, PROFILE_COLUMNS, toProfile, type ProfileRow } from "@/lib/profiles/profile";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, httpStatusFor, ok } from "@/lib/utils/result";
import type { ActionResult } from "@/types/result";
import type { Profile } from "@/types/profile";

/**
 * Profile picture endpoint (docs/API_CONTRACTS.md):
 *   POST    /api/v1/profiles/me/avatar   multipart form with one "file" field
 *   DELETE  /api/v1/profiles/me/avatar   removes the picture
 *
 * Order of checks, every time: same-site request, signed in, then the file
 * itself. The picture is stored in the visitor's OWN folder with their own
 * login, so Storage's Row Level Security applies on top of these checks.
 *
 * What is NOT done here: the server does not re-encode the image. The browser
 * shrinks and re-saves it (which also drops camera metadata) before uploading;
 * the server verifies it really is a JPEG, PNG or WebP of at most 2 MB, and the
 * bucket enforces the same limits again.
 */

function respond(result: ActionResult<{ profile: Profile }>) {
  const status = result.ok ? 200 : httpStatusFor(result.error.code);
  return NextResponse.json(result, { status, headers: { "Cache-Control": "no-store" } });
}

async function guard(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return { response: respond(fail("unavailable", "Accounts are not set up on this server yet.")) };
  }
  if (!isSameOriginRequest(request.headers, request.nextUrl.host)) {
    return { response: respond(fail("forbidden", "This request did not come from SONORA.")) };
  }
  const user = await getAuthUser();
  if (!user) {
    return { response: respond(fail("unauthenticated", "Your session has ended. Sign in again to continue.")) };
  }
  return { user };
}

async function currentAvatarPath(
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
  userId: string,
): Promise<string | null> {
  const { data } = await supabase
    .from("profiles")
    .select("avatar_path")
    .eq("id", userId)
    .maybeSingle<{ avatar_path: string | null }>();
  return data?.avatar_path ?? null;
}

export async function POST(request: NextRequest) {
  const checked = await guard(request);
  if (!checked.user) return checked.response;
  const { user } = checked;

  // Cheap early refusal before the body is read (the real check is below).
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > AVATAR_MAX_BYTES + 64 * 1024) {
    return respond(fail("validation_failed", "That picture is too large. The limit is 2 MB."));
  }

  let file: File | null = null;
  try {
    const form = await request.formData();
    const value = form.get("file");
    file = value instanceof File ? value : null;
  } catch {
    return respond(fail("validation_failed", "The upload could not be read."));
  }
  if (!file || file.size === 0) {
    return respond(fail("validation_failed", "Choose a picture to upload."));
  }
  if (file.size > AVATAR_MAX_BYTES) {
    return respond(fail("validation_failed", "That picture is too large. The limit is 2 MB."));
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = detectAvatarImageType(bytes);
  if (!type) {
    return respond(fail("validation_failed", "Use a JPEG, PNG or WebP picture."));
  }

  const supabase = await createSupabaseServerClient();
  const previousPath = await currentAvatarPath(supabase, user.id);
  const path = avatarObjectPath(user.id, randomUUID(), type.ext);

  const upload = await supabase.storage.from(AVATAR_BUCKET).upload(path, bytes, {
    contentType: type.mime,
    cacheControl: "31536000", // the file name is unique, so it can be cached for a year
    upsert: false,
  });
  if (upload.error) {
    return respond(fail("internal", "The picture could not be uploaded. Try again in a moment."));
  }

  const { data, error } = await supabase
    .from("profiles")
    .update({ avatar_path: path })
    .eq("id", user.id)
    .select(PROFILE_COLUMNS)
    .maybeSingle<ProfileRow>();

  if (error || !data) {
    // Saving the new path failed, so do not leave an orphaned file behind.
    await supabase.storage.from(AVATAR_BUCKET).remove([path]);
    return respond(fail("internal", "The picture could not be saved. Try again in a moment."));
  }

  // The new picture is in place; remove the old file (best effort: a failure
  // here leaves a harmless unused file, never a broken profile).
  if (previousPath && previousPath !== path && isOwnAvatarPath(user.id, previousPath)) {
    await supabase.storage.from(AVATAR_BUCKET).remove([previousPath]);
  }

  const { url } = getSupabasePublicConfig();
  return respond(ok({ profile: toProfile(data, url) }));
}

export async function DELETE(request: NextRequest) {
  const checked = await guard(request);
  if (!checked.user) return checked.response;
  const { user } = checked;

  const supabase = await createSupabaseServerClient();
  const previousPath = await currentAvatarPath(supabase, user.id);

  const { data, error } = await supabase
    .from("profiles")
    .update({ avatar_path: null })
    .eq("id", user.id)
    .select(PROFILE_COLUMNS)
    .maybeSingle<ProfileRow>();
  if (error || !data) {
    return respond(fail("internal", "The picture could not be removed. Try again in a moment."));
  }

  if (previousPath && isOwnAvatarPath(user.id, previousPath)) {
    await supabase.storage.from(AVATAR_BUCKET).remove([previousPath]);
  }

  const { url } = getSupabasePublicConfig();
  return respond(ok({ profile: toProfile(data, url) }));
}
