import type { NextRequest } from "next/server";

import { guardLibraryRequest } from "@/lib/music/search/route-guard";
import { respond } from "@/lib/music/spotify/route-guard";
import { listFriends } from "@/lib/rooms/queries";
import { fail, ok } from "@/lib/utils/result";

/**
 * GET /api/v1/friends
 *
 * The signed-in member's friends and the friend requests waiting in either
 * direction. Only the member's OWN friendships are ever returned (the database
 * decides, with the member's own login), and only public bits of the other
 * person: username, display name and picture. No emails.
 */
export async function GET(request: NextRequest) {
  const guard = await guardLibraryRequest(request);
  if (!guard.ok) return guard.response;

  const overview = await listFriends();
  if (!overview) return respond(fail("internal", "Your friends could not be loaded. Try again in a moment."));
  return respond(ok(overview));
}
