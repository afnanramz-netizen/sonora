import type { NextRequest } from "next/server";

import { guardLibraryRequest } from "@/lib/music/search/route-guard";
import { respond } from "@/lib/music/spotify/route-guard";
import { listMyInvitations } from "@/lib/rooms/queries";
import { fail, ok } from "@/lib/utils/result";

/**
 * GET /api/v1/invitations
 *
 * Room invitations waiting for the signed-in member (and ones that just ran
 * out). Only invitations sent TO the member are returned, with the room's name,
 * picture and size and who sent it. A private room's other details stay hidden
 * until the invitation is accepted.
 */
export async function GET(request: NextRequest) {
  const guard = await guardLibraryRequest(request);
  if (!guard.ok) return guard.response;

  const invitations = await listMyInvitations();
  if (!invitations) return respond(fail("internal", "Your invitations could not be loaded. Try again in a moment."));
  return respond(ok({ invitations }));
}
