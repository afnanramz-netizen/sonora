import { describe, expect, it } from "vitest";

import {
  POPULAR_LISTENER_THRESHOLD,
  filterFriends,
  filterRooms,
  filterTracks,
  matchesQuery,
  normalizeQuery,
} from "@/lib/search/filter";

describe("normalizeQuery and matchesQuery", () => {
  it("ignores case, spaces and accents", () => {
    expect(normalizeQuery("  CAFÉ Noir ")).toBe("cafe noir");
  });

  it("an empty query matches everything", () => {
    expect(matchesQuery("", ["anything"])).toBe(true);
    expect(matchesQuery("   ", [])).toBe(true);
  });

  it("needs every word, in any field", () => {
    expect(matchesQuery("night beats", ["Late Night Beats"])).toBe(true);
    expect(matchesQuery("night", ["Late", "Night"])).toBe(true);
    expect(matchesQuery("night rock", ["Late Night Beats"])).toBe(false);
  });

  it("skips missing fields", () => {
    expect(matchesQuery("a", [undefined, "abc"])).toBe(true);
  });
});

const room = (over: Partial<Parameters<typeof filterRooms>[0][number]>) => ({
  name: "Room",
  description: "",
  category: "Music",
  live: true,
  listeners: 10,
  hostName: "Host",
  hasFriendInside: false,
  ...over,
});

describe("filterRooms", () => {
  const rooms = [
    room({ name: "Chill Vibes", category: "Chill", listeners: 2400, hasFriendInside: true }),
    room({ name: "Midnight Lounge", category: "Music", listeners: 12 }),
    room({ name: "Study Hall", category: "Focus", live: false, listeners: 0, hostName: "Priya" }),
  ];

  it("filters by tab", () => {
    expect(filterRooms(rooms, { query: "", tab: "all", category: "All" })).toHaveLength(3);
    expect(filterRooms(rooms, { query: "", tab: "live", category: "All" }).map((r) => r.name)).toEqual(["Chill Vibes", "Midnight Lounge"]);
    expect(filterRooms(rooms, { query: "", tab: "friends", category: "All" }).map((r) => r.name)).toEqual(["Chill Vibes"]);
    expect(filterRooms(rooms, { query: "", tab: "popular", category: "All" }).map((r) => r.name)).toEqual(["Chill Vibes"]);
  });

  it("popular means at least the threshold", () => {
    const edge = [room({ listeners: POPULAR_LISTENER_THRESHOLD }), room({ listeners: POPULAR_LISTENER_THRESHOLD - 1 })];
    expect(filterRooms(edge, { query: "", tab: "popular", category: "All" })).toHaveLength(1);
  });

  it("filters by category and by text, including the host name", () => {
    expect(filterRooms(rooms, { query: "", tab: "all", category: "Focus" }).map((r) => r.name)).toEqual(["Study Hall"]);
    expect(filterRooms(rooms, { query: "lounge", tab: "all", category: "All" })).toHaveLength(1);
    expect(filterRooms(rooms, { query: "priya", tab: "all", category: "All" }).map((r) => r.name)).toEqual(["Study Hall"]);
    expect(filterRooms(rooms, { query: "zzz", tab: "all", category: "All" })).toHaveLength(0);
  });

  it("combines everything", () => {
    expect(filterRooms(rooms, { query: "chill", tab: "live", category: "Chill" })).toHaveLength(1);
    expect(filterRooms(rooms, { query: "chill", tab: "live", category: "Focus" })).toHaveLength(0);
  });
});

describe("filterFriends", () => {
  const friends = [
    { name: "Sarah Chen", username: "sarahchen", status: "online" as const, statusLine: "Hosting Chill Vibes" },
    { name: "Sophia Reed", username: "sophiareed", status: "away" as const, statusLine: "Away" },
    { name: "Daniel Brooks", username: "danielbrooks", status: "offline" as const, statusLine: "Last seen 3h ago" },
  ];

  it("searches name, username and status line", () => {
    expect(filterFriends(friends, "sarah", false)).toHaveLength(1);
    expect(filterFriends(friends, "reed", false)).toHaveLength(1);
    expect(filterFriends(friends, "hosting", false)).toHaveLength(1);
  });

  it("'online only' means online, not away or offline (matches the tab count)", () => {
    expect(filterFriends(friends, "", true).map((f) => f.username)).toEqual(["sarahchen"]);
    expect(filterFriends(friends, "", false)).toHaveLength(3);
  });
});

describe("filterTracks", () => {
  const tracks = [
    { title: "Neon Nights", artistName: "Kairo", genre: "Synthwave" },
    { title: "Glass Skyline", artistName: "Luna Hayes", genre: "Chill", album: "Tide Notes" },
  ];

  it("searches title, artist, genre and album", () => {
    expect(filterTracks(tracks, "kairo")).toHaveLength(1);
    expect(filterTracks(tracks, "tide")).toHaveLength(1);
    expect(filterTracks(tracks, "chill")).toHaveLength(1);
  });

  it("narrows by genre", () => {
    expect(filterTracks(tracks, "", "Synthwave").map((t) => t.title)).toEqual(["Neon Nights"]);
    expect(filterTracks(tracks, "", "All")).toHaveLength(2);
  });
});
