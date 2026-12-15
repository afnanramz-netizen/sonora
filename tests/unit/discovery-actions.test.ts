/**
 * The three discovery actions, called as real functions with the login and the
 * database replaced by fakes. Proves: who is asking is checked first, input is
 * checked again, only the right database function is called with only the right
 * values, answers are cleaned, and raw database text never reaches a person.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  member: { userId: "aaaaaaaa-0000-4000-8000-000000000001" } as { userId: string } | { failure: { ok: false; error: { code: string; message: string } } },
  calls: [] as { name: string; args: unknown }[],
  answer: { data: null as unknown, error: null as null | { code?: string; message?: string } },
}));

vi.mock("@/config/env.public", () => ({ getSupabasePublicConfig: () => ({ url: "https://p.supabase.co", publishableKey: "pk" }), isSupabaseConfigured: () => true }));
vi.mock("@/features/library/require-member", () => ({ requireMember: async () => state.member }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    rpc: async (name: string, args?: unknown) => {
      state.calls.push({ name, args });
      return state.answer;
    },
  }),
}));

import { discoverPeopleAction, listRoomReportsAction, reportRoomAction } from "@/features/discovery/actions";

const ROOM = "dddddddd-0000-4000-8000-000000000004";
const BOB = "bbbbbbbb-0000-4000-8000-000000000002";
const person = {
  id: BOB,
  username: "bob_b",
  display_name: "Bob",
  avatar_path: null,
  bio: null,
  relationship: "none",
  following: false,
  can_follow: true,
  score: 3,
  reasons: { mutual: { count: 1, people: [] }, tags: [], rooms: [], artists: 0, follows_you: false },
};

beforeEach(() => {
  state.member = { userId: "aaaaaaaa-0000-4000-8000-000000000001" };
  state.calls = [];
  state.answer = { data: null, error: null };
});

const signedOut = { failure: { ok: false as const, error: { code: "unauthenticated", message: "Your session has ended. Sign in again to continue." } } };

describe("finding people", () => {
  it("asks discover_people for the first page and returns the cleaned people", async () => {
    state.answer = { data: { total: 1, items: [person, { junk: 1 }] }, error: null };
    const result = await discoverPeopleAction({});
    expect(result).toMatchObject({ ok: true, data: { total: 1, items: [{ id: BOB, username: "bob_b", canFollow: true }] } });
    expect((result as { data: { items: unknown[] } }).data.items).toHaveLength(1);
    expect(state.calls).toEqual([{ name: "discover_people", args: { p_query: null, p_genre: null, p_limit: 12, p_offset: 0 } }]);
  });

  it("passes words and a genre, cleaned, and works out the page", async () => {
    state.answer = { data: { total: 0, items: [] }, error: null };
    await discoverPeopleAction({ query: "  mira\u0000 ellis ", genre: " Jazz ", page: 3 });
    expect(state.calls[0]!.args).toEqual({ p_query: "mira  ellis", p_genre: "Jazz", p_limit: 12, p_offset: 24 });
    state.calls = [];
    await discoverPeopleAction({ query: "   ", genre: "" });
    expect(state.calls[0]!.args).toMatchObject({ p_query: null, p_genre: null });
    state.calls = [];
    await discoverPeopleAction({ query: "x".repeat(200) });
    expect((state.calls[0]!.args as { p_query: string }).p_query).toHaveLength(60);
    state.calls = [];
    expect((await discoverPeopleAction({ query: "x".repeat(300) })).ok).toBe(false); // absurdly long: refused, not cut
    expect(state.calls).toEqual([]);
    expect((await discoverPeopleAction(undefined)).ok).toBe(true);
  });

  it("refuses an odd page or a value that is not text, without asking the database", async () => {
    for (const bad of [{ page: 0 }, { page: 81 }, { page: 1.5 }, { page: "2" }, { query: 5 }, { genre: ["jazz"] }, "jazz", 7]) {
      expect((await discoverPeopleAction(bad)).ok, JSON.stringify(bad)).toBe(false);
    }
    expect(state.calls).toEqual([]);
  });

  it("stops at once for someone who is not signed in", async () => {
    state.member = signedOut;
    expect(await discoverPeopleAction({})).toMatchObject({ ok: false, error: { code: "unauthenticated" } });
    expect(await reportRoomAction({ roomId: ROOM, reason: "spam" })).toMatchObject({ ok: false, error: { code: "unauthenticated" } });
    expect(await listRoomReportsAction({ roomId: ROOM })).toMatchObject({ ok: false, error: { code: "unauthenticated" } });
    expect(state.calls).toEqual([]);
  });

  it("says plainly when the server has not had the update, when asked too fast, and hides raw text", async () => {
    state.answer = { data: null, error: { code: "PGRST202", message: "Could not find the function public.discover_people" } };
    expect(await discoverPeopleAction({})).toMatchObject({ ok: false, error: { code: "unavailable", message: "People are not available yet on this server." } });
    state.answer = { data: null, error: { code: "54000", message: "rate_limited" } };
    expect(await discoverPeopleAction({})).toMatchObject({ ok: false, error: { code: "rate_limited" } });
    state.answer = { data: null, error: { code: "XX000", message: "relation secret_table does not exist" } };
    const failed = await discoverPeopleAction({});
    expect(failed).toMatchObject({ ok: false, error: { code: "unavailable" } });
    expect(JSON.stringify(failed)).not.toContain("secret_table");
    state.answer = { data: { oops: true }, error: null };
    expect(await discoverPeopleAction({})).toMatchObject({ ok: false, error: { code: "unavailable" } });
  });
});

describe("reporting a room", () => {
  it("sends the room, the reason and the words, and nothing from the browser about who is asking", async () => {
    expect(await reportRoomAction({ roomId: ROOM, reason: "harassment", details: "  Targets one member.  ", reporterId: "someone-else" })).toEqual({ ok: true, data: undefined });
    expect(state.calls).toStrictEqual([{ name: "report_room", args: { p_room: ROOM, p_reason: "harassment", p_details: "Targets one member." } }]);
    state.calls = [];
    await reportRoomAction({ roomId: ROOM, reason: "other" });
    expect(state.calls[0]!.args).toStrictEqual({ p_room: ROOM, p_reason: "other", p_details: null });
    state.calls = [];
    await reportRoomAction({ roomId: ROOM, reason: "other", details: "   " });
    expect(state.calls[0]!.args).toStrictEqual({ p_room: ROOM, p_reason: "other", p_details: null });
  });

  it("refuses a reason that is not on the list, bad words or a bad room, without asking the database", async () => {
    for (const bad of [null, {}, { roomId: ROOM }, { roomId: ROOM, reason: "boring" }, { roomId: "nope", reason: "spam" }, { roomId: ROOM, reason: "spam", details: "x".repeat(501) }, { roomId: ROOM, reason: "spam", details: "a\u0007b" }, { roomId: [ROOM], reason: "spam" }]) {
      expect((await reportRoomAction(bad)).ok, JSON.stringify(bad)).toBe(false);
    }
    expect(state.calls).toEqual([]);
  });

  it("gives each database refusal its own plain sentence", async () => {
    const cases: [string, string, string][] = [
      ["already_reported", "conflict", "already reported"],
      ["cannot_report_own_room", "validation_failed", "your own room"],
      ["room_not_found", "not_found", "could not be found"],
      ["invalid_reason", "validation_failed", "Choose why"],
      ["invalid_details", "validation_failed", "500 characters"],
    ];
    for (const [code, kind, words] of cases) {
      state.answer = { data: null, error: { code: "P0001", message: code } };
      const result = await reportRoomAction({ roomId: ROOM, reason: "spam" });
      expect(result, code).toMatchObject({ ok: false, error: { code: kind } });
      expect(JSON.stringify(result), code).toContain(words);
      expect(JSON.stringify(result), code).not.toContain(code);
    }
    state.answer = { data: null, error: { code: "54000", message: "rate_limited" } };
    expect(await reportRoomAction({ roomId: ROOM, reason: "spam" })).toMatchObject({ ok: false, error: { code: "rate_limited" } });
  });
});

describe("reading the reports about your room", () => {
  const answer = { open_count: 2, items: [{ id: ROOM, reason: "spam", details: "Links.", status: "open", created_at: "2026-12-15T10:00:00Z" }, { id: BOB, reason: "other", details: null, status: "reviewed", created_at: "2026-12-14T10:00:00Z" }] };

  it("asks for one room's reports and returns them cleaned, with no reporter", async () => {
    state.answer = { data: answer, error: null };
    const result = await listRoomReportsAction({ roomId: ROOM });
    expect(result).toEqual({
      ok: true,
      data: {
        openCount: 2,
        items: [
          { id: ROOM, reason: "spam", details: "Links.", status: "open", createdAt: "2026-12-15T10:00:00Z" },
          { id: BOB, reason: "other", details: null, status: "reviewed", createdAt: "2026-12-14T10:00:00Z" },
        ],
      },
    });
    expect(state.calls).toStrictEqual([{ name: "list_room_reports", args: { p_room: ROOM } }]);
    expect(JSON.stringify(result)).not.toMatch(/reporter/);
  });

  it("refuses a bad room, says it is not allowed for others, and refuses an answer it does not understand", async () => {
    expect((await listRoomReportsAction({ roomId: "nope" })).ok).toBe(false);
    expect(state.calls).toEqual([]);
    state.answer = { data: null, error: { code: "42501", message: "not_allowed" } };
    expect(await listRoomReportsAction({ roomId: ROOM })).toMatchObject({ ok: false, error: { code: "forbidden", message: "Only the host and moderators can see the reports." } });
    state.answer = { data: { open_count: 1, items: [{ id: "x", reason: "weird", details: null, status: "open", created_at: "t" }] }, error: null };
    expect(await listRoomReportsAction({ roomId: ROOM })).toMatchObject({ ok: false, error: { code: "unavailable" } });
    state.answer = { data: { open_count: 1, items: [{ id: ROOM, reason: "spam", details: null, status: "archived", created_at: "t" }] }, error: null };
    expect(await listRoomReportsAction({ roomId: ROOM })).toMatchObject({ ok: false, error: { code: "unavailable" } }); // an unknown status is not shown
    state.answer = { data: "nope", error: null };
    expect(await listRoomReportsAction({ roomId: ROOM })).toMatchObject({ ok: false, error: { code: "unavailable" } });
  });
});
