import { type NextRequest } from "next/server";

import { getChatConfig } from "@/config/env.server";
import { validateFile } from "@/lib/messaging/files";
import { CHAT_BUCKET, chatFailure, guardChatRequest, isUuid, respond } from "@/lib/messaging/route-support";
import { fail, ok } from "@/lib/utils/result";

/**
 * Step 1 of sharing a file (docs/API_CONTRACTS.md):
 *   POST /api/v1/chat/attachments   { roomId | conversationId, fileName, size }
 *
 * Checks, in order: same-site request, signed in, the file (name, size against
 * the configured limit, type and extension on the allowlist), then asks the
 * DATABASE to approve it (membership, friendship, room open, rate limits, the
 * type allowlist again, a size ceiling). Only an approved file gets an upload
 * ticket: a short-lived address that can accept bytes for that ONE path in the
 * private "chat-media" bucket. Storage's own rules refuse bytes for any path the
 * database did not approve, so this route is a convenience, not the only gate.
 *
 * Also tidies up this person's abandoned uploads from earlier.
 */
interface PrepareBody {
  roomId?: unknown;
  conversationId?: unknown;
  fileName?: unknown;
  size?: unknown;
}

export async function POST(request: NextRequest) {
  const checked = await guardChatRequest(request, { changesData: true });
  if (!checked.user) return checked.response;
  const { supabase } = checked;

  if (Number(request.headers.get("content-length") ?? "0") > 4096) {
    return respond(fail("validation_failed", "That request was too large."));
  }
  let body: PrepareBody;
  try {
    body = (await request.json()) as PrepareBody;
  } catch {
    return respond(fail("validation_failed", "The request could not be read."));
  }
  const roomId = body.roomId === undefined || body.roomId === null ? null : body.roomId;
  const conversationId = body.conversationId === undefined || body.conversationId === null ? null : body.conversationId;
  if ((roomId === null) === (conversationId === null) || (roomId !== null && !isUuid(roomId)) || (conversationId !== null && !isUuid(conversationId))) {
    return respond(fail("validation_failed", "Say which room or conversation the file is for."));
  }
  if (typeof body.fileName !== "string" || typeof body.size !== "number") {
    return respond(fail("validation_failed", "The file details are missing."));
  }

  const file = validateFile(body.fileName, body.size, getChatConfig().maxUploadBytes);
  if (!file.ok) return respond(fail("validation_failed", file.message));

  // Remove what this person left behind earlier (their own files only, with their own login).
  const stale = await supabase.rpc("take_stale_attachments");
  if (!stale.error && Array.isArray(stale.data) && stale.data.length > 0) {
    await supabase.storage.from(CHAT_BUCKET).remove(stale.data as string[]);
  }

  const prepared = await supabase.rpc("prepare_attachment", {
    p_room_id: roomId,
    p_conversation_id: conversationId,
    p_file_name: file.fileName,
    p_mime: file.mimeType,
    p_size: body.size,
  });
  if (prepared.error) return respond(chatFailure(prepared.error));
  const approval = prepared.data as { id?: string; path?: string; kind?: string; fileName?: string } | null;
  if (!approval?.id || !approval.path) return respond(fail("internal", "The upload could not be set up. Try again in a moment."));

  const ticket = await supabase.storage.from(CHAT_BUCKET).createSignedUploadUrl(approval.path);
  if (ticket.error || !ticket.data?.signedUrl) {
    await supabase.rpc("discard_attachment", { p_attachment_id: approval.id });
    return respond(fail("internal", "The upload could not be set up. Try again in a moment."));
  }

  return respond(
    ok({
      attachmentId: approval.id,
      path: approval.path,
      uploadUrl: ticket.data.signedUrl,
      fileName: approval.fileName ?? file.fileName,
      mimeType: file.mimeType,
      kind: approval.kind ?? file.kind,
    }),
  );
}
