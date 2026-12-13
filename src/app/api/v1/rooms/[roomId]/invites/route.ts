import type { NextRequest } from "next/server";

import { guardLibraryRequest } from "@/lib/music/search/route-guard";
import { respond } from "@/lib/music/spotify/route-guard";
import { ROOM_ID_PATTERN } from "@/lib/rooms/invite";
import { listRoomInvitations, listRoomInviteLinks } from "@/lib/rooms/queries";
import { fail, ok } from "@/lib/utils/result";

/**
 * GET /api/v1/rooms/<room id>/invites
 *
 * What has been sent from a room: invitations to friends and links (never a
 * link's token, which cannot be read back). The host and moderators see
 * everything; any other member sees only their own links; anyone else gets
 * nothing. The database decides that with the member's own login.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ roomId: string }> }) {
  const guard = await guardLibraryRequest(request);
  if (!guard.ok) return guard.response;

  const { roomId } = await context.params;
  if (!ROOM_ID_PATTERN.test(roomId)) return respond(fail("not_found", "That room does not exist, or you are not in it."));

  const [invitations, links] = await Promise.all([listRoomInvitations(roomId), listRoomInviteLinks(roomId)]);
  if (!invitations || !links) return respond(fail("internal", "The invitations could not be loaded. Try again in a moment."));
  return respond(ok({ invitations, links }));
}
