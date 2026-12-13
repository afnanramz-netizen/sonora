import type { NextRequest } from "next/server";

import { MAX_ROOMS_LISTED, roomsHolding, type RoomChoice } from "@/lib/rooms/add-songs";
import { guardLibraryRequest } from "@/lib/music/search/route-guard";
import { respond } from "@/lib/music/spotify/route-guard";
import { parseTrackKey } from "@/lib/library/track-ref";
import { listMyRooms } from "@/lib/rooms/queries";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, ok } from "@/lib/utils/result";

/**
 * GET /api/v1/rooms/mine?item=spotify:ID
 *
 * The rooms the signed-in member is in (newest first, at most 50), for the
 * "Add to a room" picker. With `item`, also which of those rooms already hold
 * that song, so the picker can say so. Only rooms the member belongs to are
 * ever listed: the database decides that with the member's own login, and a
 * private room is never named to anyone outside it. Nothing is stored.
 */
export async function GET(request: NextRequest) {
  const guard = await guardLibraryRequest(request);
  if (!guard.ok) return guard.response;

  const itemParam = request.nextUrl.searchParams.get("item");
  const item = itemParam ? parseTrackKey(itemParam) : null;
  if (itemParam && !item) return respond(fail("validation_failed", "That is not a valid song."));

  const listed = await listMyRooms(guard.user.id);
  if (!listed) return respond(fail("internal", "Your rooms could not be loaded. Try again in a moment."));
  const summaries = listed.slice(0, MAX_ROOMS_LISTED);
  const rooms: RoomChoice[] = summaries.map((room) => ({
    id: room.id,
    name: room.name,
    source: room.source,
    isPrivate: room.isPrivate,
    role: room.role,
  }));

  let containing: string[] = [];
  if (item && rooms.length > 0) {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase
      .from("room_queue_items")
      .select("room_id, provider_item_id")
      .in("room_id", rooms.map((room) => room.id))
      .eq("provider", item.provider)
      .eq("provider_item_id", item.providerId);
    containing = roomsHolding((data ?? []) as { room_id: string; provider_item_id: string }[], item.providerId);
  }

  return respond(ok({ rooms, containing }));
}
