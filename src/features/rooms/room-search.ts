import { friends } from "@/lib/mock-data/friends";
import { userName } from "@/lib/mock-data/lookup";
import type { FilterableRoom } from "@/lib/search/filter";
import type { RoomSummary } from "@/types/content";

/** Rooms where a friend is "in the room right now" (their presence line in the demo data). */
const roomsWithFriends = new Set(friends.flatMap((friend) => (friend.roomId ? [friend.roomId] : [])));

/** A demo room reshaped for `filterRooms`: host name resolved, friends detected. */
export type SearchableRoom = FilterableRoom & { readonly room: RoomSummary };

export function toSearchableRoom(room: RoomSummary): SearchableRoom {
  return {
    room,
    name: room.name,
    description: room.description,
    category: room.category,
    live: room.live,
    listeners: room.listeners,
    hostName: userName(room.hostId),
    hasFriendInside: roomsWithFriends.has(room.id),
  };
}
