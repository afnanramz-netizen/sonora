import { type NextRequest } from "next/server";

import { FILE_LINK_SECONDS } from "@/lib/messaging/limits";
import { SNIFF_BYTES, sniffMatches } from "@/lib/messaging/files";
import { CHAT_BUCKET, chatFailure, guardChatRequest, isUuid, readHead, respond, type ServerSupabase } from "@/lib/messaging/route-support";
import { fail, ok } from "@/lib/utils/result";

/**
 * One file in chat (docs/API_CONTRACTS.md):
 *   POST    /api/v1/chat/attachments/<id>   step 2: the upload finished, check it
 *   GET     /api/v1/chat/attachments/<id>   a short-lived signed link to open it
 *   DELETE  /api/v1/chat/attachments/<id>   cancel / discard a file not in a message
 */
type Context = { params: Promise<{ attachmentId: string }> };

async function discard(supabase: ServerSupabase, attachmentId: string) {
  const { data } = await supabase.rpc("discard_attachment", { p_attachment_id: attachmentId });
  if (typeof data === "string") await supabase.storage.from(CHAT_BUCKET).remove([data]);
}

/** The first bytes of an uploaded file, read through a link that lasts one minute. */
async function firstBytes(supabase: ServerSupabase, path: string): Promise<Uint8Array | null> {
  const link = await supabase.storage.from(CHAT_BUCKET).createSignedUrl(path, 60);
  if (link.error || !link.data?.signedUrl) return null;
  try {
    const response = await fetch(link.data.signedUrl, { headers: { Range: `bytes=0-${SNIFF_BYTES - 1}` }, cache: "no-store" });
    if (!response.ok) return null;
    return await readHead(response, SNIFF_BYTES);
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest, context: Context) {
  const { attachmentId } = await context.params;
  if (!isUuid(attachmentId)) return respond(fail("not_found", "That file does not exist."));
  const checked = await guardChatRequest(request, { changesData: true });
  if (!checked.user) return checked.response;
  const { supabase } = checked;

  const pending = await supabase.rpc("get_pending_attachment", { p_attachment_id: attachmentId });
  if (pending.error) return respond(chatFailure(pending.error));
  const info = pending.data as { path?: string; mimeType?: string } | null;
  if (!info?.path || !info.mimeType) return respond(fail("not_found", "That file does not exist."));

  // The database will check Storage's own record (size and type). Here the file's
  // first bytes must be what its type promises, so a program renamed ".png" is refused.
  const head = await firstBytes(supabase, info.path);
  if (!head) return respond(fail("conflict", "The upload did not arrive. Try again."));
  if (!sniffMatches(info.mimeType, head)) {
    await discard(supabase, attachmentId);
    return respond(fail("validation_failed", "That file isn't what its name says it is, so it can't be shared."));
  }

  const completed = await supabase.rpc("complete_attachment", { p_attachment_id: attachmentId });
  if (completed.error) {
    // A file whose size or type does not match what was approved never becomes usable.
    if (/upload_mismatch/.test(completed.error.message ?? "")) await discard(supabase, attachmentId);
    return respond(chatFailure(completed.error));
  }
  return respond(ok(completed.data));
}

export async function GET(request: NextRequest, context: Context) {
  const { attachmentId } = await context.params;
  if (!isUuid(attachmentId)) return respond(fail("not_found", "That file does not exist."));
  const checked = await guardChatRequest(request, { changesData: false });
  if (!checked.user) return checked.response;
  const { supabase } = checked;

  const access = await supabase.rpc("get_attachment_access", { p_attachment_id: attachmentId });
  if (access.error) return respond(chatFailure(access.error));
  const file = access.data as { path: string; fileName: string; mimeType: string; sizeBytes: number; kind: string } | null;
  if (!file?.path) return respond(fail("not_found", "That file is no longer available."));

  // Documents download; pictures, video and audio open inline.
  const link = await supabase.storage
    .from(CHAT_BUCKET)
    .createSignedUrl(file.path, FILE_LINK_SECONDS, file.kind === "document" ? { download: file.fileName } : undefined);
  if (link.error || !link.data?.signedUrl) return respond(fail("internal", "The file could not be opened. Try again in a moment."));

  return respond(
    ok({
      url: link.data.signedUrl,
      expiresAt: Date.now() + FILE_LINK_SECONDS * 1000,
      fileName: file.fileName,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      kind: file.kind,
    }),
  );
}

export async function DELETE(request: NextRequest, context: Context) {
  const { attachmentId } = await context.params;
  if (!isUuid(attachmentId)) return respond(fail("not_found", "That file does not exist."));
  const checked = await guardChatRequest(request, { changesData: true });
  if (!checked.user) return checked.response;
  await discard(checked.supabase, attachmentId);
  return respond(ok());
}
