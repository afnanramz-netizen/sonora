/**
 * Search and filter rules for the demo lists. Plain functions with no React,
 * so they are unit tested and can be reused when the lists come from a real
 * database (the same rules will then run as queries).
 */

/** Lower-case, trimmed, accent-insensitive form of a search string. */
export function normalizeQuery(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * True when every word of the query appears in at least one field.
 * An empty query matches everything.
 */
export function matchesQuery(
  query: string,
  fields: ReadonlyArray<string | undefined>,
): boolean {
  const words = normalizeQuery(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = normalizeQuery(fields.filter(Boolean).join(" "));
  return words.every((word) => haystack.includes(word));
}

export type RoomListTab = "all" | "live" | "friends" | "popular";

export interface RoomFilterInput {
  query: string;
  tab: RoomListTab;
  /** "All" or a category name. */
  category: string;
}

export interface FilterableRoom {
  readonly name: string;
  readonly description: string;
  readonly category: string;
  readonly live: boolean;
  readonly listeners: number;
  readonly hostName: string;
  readonly hasFriendInside: boolean;
}

/** How many listeners count as "popular" in the demo. */
export const POPULAR_LISTENER_THRESHOLD = 500;

export function filterRooms<T extends FilterableRoom>(
  rooms: readonly T[],
  { query, tab, category }: RoomFilterInput,
): T[] {
  return rooms.filter((room) => {
    if (category !== "All" && room.category !== category) return false;
    if (tab === "live" && !room.live) return false;
    if (tab === "friends" && !room.hasFriendInside) return false;
    if (tab === "popular" && room.listeners < POPULAR_LISTENER_THRESHOLD) return false;
    return matchesQuery(query, [room.name, room.description, room.category, room.hostName]);
  });
}

export type FriendListTab = "all" | "online" | "requests";

export interface FilterableFriend {
  readonly name: string;
  readonly username: string;
  readonly status: "online" | "away" | "offline";
  readonly statusLine: string;
}

export function filterFriends<T extends FilterableFriend>(
  friends: readonly T[],
  query: string,
  onlineOnly: boolean,
): T[] {
  return friends.filter((friend) => {
    if (onlineOnly && friend.status !== "online") return false;
    return matchesQuery(query, [friend.name, friend.username, friend.statusLine]);
  });
}

export interface FilterableTrack {
  readonly title: string;
  readonly artistName: string;
  readonly genre: string;
  readonly album?: string;
}

export function filterTracks<T extends FilterableTrack>(
  tracks: readonly T[],
  query: string,
  genre = "All",
): T[] {
  return tracks.filter((track) => {
    if (genre !== "All" && track.genre !== genre) return false;
    return matchesQuery(query, [track.title, track.artistName, track.genre, track.album]);
  });
}
