/**
 * The two server reads discovery adds to the rooms code, with the database replaced
 * by a fake: the room list asks for exactly what was searched (and only that), reads
 * the most used tags beside it without ever failing the list, and one room's community
 * is read or politely refused.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  calls: [] as { name: string; args: unknown }[],
  answers: {} as Record<string, { data: unknown; error: null | { code?: string; message?: string } }>,
}));

vi.mock("@/config/env.public", () => ({ getSupabasePublicConfig: () => ({ url: "https://p.supabase.co", publishableKey: "pk" }), isSupabaseConfigured: () => true }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    rpc: async (name: string, args?: unknown) => {
      state.calls.push({ name, args });
      return state.answers[name] ?? { data: null, error: null };
    },
  }),
}));

import { discoverRooms, getRoomCommunity } from "@/lib/rooms/queries";

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const row = {
  id: ID(1),
  name: "Late Night Lo-Fi",
  description: null,
  category: "Chill",
  music_source: "spotify",
  cover_path: null,
  host_id: ID(2),
  host_username: "mira_ellis",
  host_display_name: "Mira Ellis",
  host_avatar_path: null,
  member_count: 3,
  max_members: 50,
  has_space: true,
  is_member: false,
  created_at: "2026-12-15T10:00:00Z",
  total_count: 27,
  tags: ["lo-fi"],
  moderators: [],
  listening_now: 1,
  joined_24h: 2,
  friends_here: { count: 0, people: [] },
};

beforeEach(() => {
  state.calls = [];
  state.answers = {};
});

describe("the public room list", () => {
  it("sends what was searched, only what was asked for, and the page's offset", async () => {
    state.answers.discover_rooms = { data: [row], error: null };
    await discoverRooms({ query: "chill", source: "spotify", sort: "trending", page: 3 });
    expect(state.calls[0]).toEqual({ name: "discover_rooms", args: { p_query: "chill", p_source: "spotify", p_sort: "trending", p_limit: 12, p_offset: 24 } });
    state.calls = [];
    await discoverRooms({ query: null, source: null, category: "Focus", tag: "lo-fi", sort: "newest", page: 1 });
    expect(state.calls[0]!.args).toEqual({ p_query: null, p_source: null, p_sort: "newest", p_limit: 12, p_offset: 0, p_category: "Focus", p_tag: "lo-fi" });
  });

  it("returns the rooms with their community, the total, and the most used tags", async () => {
    state.answers.discover_rooms = { data: [row], error: null };
    state.answers.list_room_tags = { data: [{ tag: "lo-fi", room_count: "5" }, { tag: "jazz", room_count: 2 }, { tag: 7, room_count: 1 }], error: null };
    const page = await discoverRooms({ query: null, source: null, sort: "newest", page: 1 });
    expect(page).toMatchObject({ total: 27, page: 1, pageSize: 12 });
    expect(page?.rooms[0]).toMatchObject({ name: "Late Night Lo-Fi", tags: ["lo-fi"], listeningNow: 1, joinedToday: 2 });
    expect(page?.popularTags).toEqual([{ tag: "lo-fi", count: 5 }, { tag: "jazz", count: 2 }]);
    expect(state.calls.map((call) => call.name)).toEqual(["discover_rooms", "list_room_tags"]);
    expect(state.calls[1]!.args).toEqual({ p_limit: 16 });
  });

  it("still lists the rooms when the tags cannot be read, and says nothing when the list itself fails", async () => {
    state.answers.discover_rooms = { data: [row], error: null };
    state.answers.list_room_tags = { data: null, error: { code: "PGRST202", message: "Could not find the function public.list_room_tags" } };
    expect((await discoverRooms({ query: null, source: null, sort: "newest", page: 1 }))?.popularTags).toEqual([]);
    state.answers.discover_rooms = { data: null, error: { code: "XX000", message: "boom" } };
    expect(await discoverRooms({ query: null, source: null, sort: "newest", page: 1 })).toBeNull();
    state.answers.discover_rooms = { data: [], error: null };
    expect(await discoverRooms({ query: "zzz", source: null, sort: "newest", page: 1 })).toMatchObject({ rooms: [], total: 0 });
  });
});

describe("one room's community", () => {
  it("is read, and an odd answer becomes an empty community", async () => {
    state.answers.get_room_community = {
      data: { tags: ["jazz"], moderators: [{ id: ID(2), username: "mira_ellis", display_name: "Mira", avatar_path: null, role: "host" }], listening_now: 2, joined_24h: 1, friends_here: { count: 1, people: [{ id: ID(3), username: "jonas_park", display_name: "Jonas", avatar_path: null }] } },
      error: null,
    };
    const community = await getRoomCommunity(ID(1));
    expect(community).toMatchObject({ tags: ["jazz"], listeningNow: 2, joinedToday: 1, friendsHere: { count: 1 } });
    expect(community?.moderators[0]).toMatchObject({ role: "host", person: { displayName: "Mira" } });
    expect(state.calls[0]).toEqual({ name: "get_room_community", args: { p_room: ID(1) } });
    state.answers.get_room_community = { data: { tags: "x" }, error: null };
    expect(await getRoomCommunity(ID(1))).toMatchObject({ tags: [], moderators: [], listeningNow: 0 });
  });

  it("is null when the person may not see the room, or the server has not had the update", async () => {
    state.answers.get_room_community = { data: null, error: null };
    expect(await getRoomCommunity(ID(1))).toBeNull();
    state.answers.get_room_community = { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
    expect(await getRoomCommunity(ID(1))).toBeNull();
    state.answers.get_room_community = { data: "nope", error: null };
    expect(await getRoomCommunity(ID(1))).toBeNull();
  });
});
