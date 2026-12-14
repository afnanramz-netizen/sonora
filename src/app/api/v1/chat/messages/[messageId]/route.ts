import { type NextRequest } from "next/server";

import { CHAT_BUCKET, chatFailure, guardChatRequest, isUuid, respond } from "@/lib/messaging/route-support";
import { fail, ok } from "@/lib/utils/result";

/**
 * Delete a message (docs/API_CONTRACTS.md):
 *   DELETE /api/v1/chat/messages/<id>
 *
 * The database decides who may (the author; in a room also the host or a
 * Moderator), blanks the message and hands back the storage paths of its files.
 * This route then deletes those files with the same person's login, which
 * Storage's own rules allow only for the uploader or a room's host or Moderator.
 */
export async function DELETE(request: NextRequest, context: { params: Promise<{ messageId: string }> }) {
  const { messageId } = await context.params;
  if (!isUuid(messageId)) return respond(fail("not_found", "That message does not exist."));
  const checked = await guardChatRequest(request, { changesData: true });
  if (!checked.user) return checked.response;
  const { supabase } = checked;

  const deleted = await supabase.rpc("delete_message", { p_message_id: messageId });
  if (deleted.error) return respond(chatFailure(deleted.error));

  const paths = Array.isArray(deleted.data) ? (deleted.data as string[]) : [];
  let filesRemoved = true;
  if (paths.length > 0) {
    const removal = await supabase.storage.from(CHAT_BUCKET).remove(paths);
    filesRemoved = !removal.error;
  }
  // The message is gone either way; a failed file cleanup is reported, not hidden.
  return respond(ok({ files: paths.length, filesRemoved }));
}
