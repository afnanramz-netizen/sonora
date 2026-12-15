/**
 * The four feed actions, called as real functions with the login and the database
 * replaced by fakes. Proves: who is asking is checked first, input is checked again,
 * only the right database function is called with only the right values, answers are
 * cleaned, and raw database text never reaches a person.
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

import { hideActivityAction, loadFeedPageAction, loadListeningNowAction, toggleReactionAction } from "@/features/feed/actions";

const EVENT = "eeeeeeee-0000-4000-8000-000000000005";
const BOB = "bbbbbbbb-0000-4000-8000-000000000002";
const ROOM = "dddddddd-0000-4000-8000-000000000004";
const person = { id: BOB, username: "bob", display_name: "Bob", avatar_path: null };
const room = { id: ROOM, name: "Late Night Lo-Fi", category: "Chill", music_source: "spotify", member_count: 3 };
const row = { id: EVENT, kind: "room_opened", created_at: "2026-12-14T10:00:00Z", relationship: "friend", actor: person, room, target: null, achievement: null, reactions: {}, mine: [] };

beforeEach(() => {
  state.member = { userId: "aaaaaaaa-0000-4000-8000-000000000001" };
  state.calls = [];
  state.answer = { data: null, error: null };
});

const signedOut = { failure: { ok: false as const, error: { code: "unauthenticated", message: "Your session has ended. Sign in again to continue." } } };

describe("loading the feed", () => {
  it("asks get_feed for the first page of a view and returns the cleaned page", async () => {
    state.answer = { data: { items: [row, { junk: true }], next: { score: 1800000000, id: EVENT } }, error: null };
    const result = await loadFeedPageAction({ filter: "rooms", cursor: null });
    expect(result).toMatchObject({ ok: true, data: { items: [{ id: EVENT, kind: "room_opened" }], next: { score: 1800000000, id: EVENT } } });
    expect((result as { data: { items: unknown[] } }).data.items).toHaveLength(1);
    expect(state.calls).toEqual([{ name: "get_feed", args: { p_filter: "rooms", p_limit: 20, p_cursor_score: null, p_cursor_id: null } }]);
  });

  it("passes the cursor back exactly as given", async () => {
    state.answer = { data: { items: [], next: null }, error: null };
    await loadFeedPageAction({ filter: "all", cursor: { score: 1800000000, id: EVENT } });
    expect(state.calls[0]!.args).toEqual({ p_filter: "all", p_limit: 20, p_cursor_score: 1800000000, p_cursor_id: EVENT });
  });

  it("refuses a view or cursor that cannot be right, without asking the database", async () => {
    for (const bad of [null, {}, { filter: "everything", cursor: null }, { filter: "all" }, { filter: "all", cursor: { score: 1.5, id: EVENT } }, { filter: "all", cursor: { score: 1, id: "nope" } }, { filter: "all", cursor: { score: Number.MAX_SAFE_INTEGER + 10, id: EVENT } }, { filter: ["all"], cursor: null }, "all"]) {
      expect((await loadFeedPageAction(bad)).ok, JSON.stringify(bad)).toBe(false);
    }
    expect(state.calls).toEqual([]);
  });

  it("stops at once for someone who is not signed in", async () => {
    state.member = signedOut;
    expect(await loadFeedPageAction({ filter: "all", cursor: null })).toMatchObject({ ok: false, error: { code: "unauthenticated" } });
    expect(await loadListeningNowAction()).toMatchObject({ ok: false, error: { code: "unauthenticated" } });
    expect(await toggleReactionAction({ eventId: EVENT, emoji: "❤️" })).toMatchObject({ ok: false, error: { code: "unauthenticated" } });
    expect(await hideActivityAction({ eventId: EVENT })).toMatchObject({ ok: false, error: { code: "unauthenticated" } });
    expect(state.calls).toEqual([]);
  });

  it("says plainly when the server has not had the update, when asked too fast, and hides raw database text", async () => {
    state.answer = { data: null, error: { code: "PGRST202", message: "Could not find the function public.get_feed" } };
    expect(await loadFeedPageAction({ filter: "all", cursor: null })).toMatchObject({ ok: false, error: { code: "unavailable", message: "The feed is not available yet on this server." } });
    state.answer = { data: null, error: { code: "54000", message: "rate_limited" } };
    expect(await loadFeedPageAction({ filter: "all", cursor: null })).toMatchObject({ ok: false, error: { code: "rate_limited" } });
    state.answer = { data: null, error: { code: "XX000", message: "relation secret_table does not exist" } };
    const failed = await loadFeedPageAction({ filter: "all", cursor: null });
    expect(failed).toMatchObject({ ok: false, error: { code: "unavailable" } });
    expect(JSON.stringify(failed)).not.toContain("secret_table");
  });

  it("treats an answer that is not a page as unavailable, never as an empty feed", async () => {
    state.answer = { data: { oops: true }, error: null };
    expect(await loadFeedPageAction({ filter: "all", cursor: null })).toMatchObject({ ok: false, error: { code: "unavailable" } });
  });
});

describe("who is listening now", () => {
  it("asks for the list and returns it cleaned", async () => {
    state.answer = { data: [{ user: person, relationship: "friend", room, since: "2026-12-14T10:00:00Z" }, { bad: 1 }], error: null };
    expect(await loadListeningNowAction()).toMatchObject({ ok: true, data: { items: [{ user: { id: BOB }, relationship: "friend", room: { name: "Late Night Lo-Fi" } }] } });
    expect(state.calls).toEqual([{ name: "get_listening_now", args: undefined }]);
  });

  it("is unavailable when the answer is not a list", async () => {
    state.answer = { data: { oops: 1 }, error: null };
    expect(await loadListeningNowAction()).toMatchObject({ ok: false, error: { code: "unavailable" } });
  });
});

describe("reacting", () => {
  it("sends the item and the emoji, and returns the new counts cleaned", async () => {
    state.answer = { data: { id: EVENT, reactions: { "❤️": 2 }, mine: ["❤️"] }, error: null };
    expect(await toggleReactionAction({ eventId: EVENT, emoji: "❤️", extra: "x" })).toEqual({ ok: true, data: { id: EVENT, reactions: { "❤️": 2 }, mine: ["❤️"] } });
    expect(state.calls).toEqual([{ name: "toggle_activity_reaction", args: { p_event: EVENT, p_emoji: "❤️" } }]);
  });

  it("refuses a bad item or an emoji that is not one of the eight, without asking the database", async () => {
    for (const bad of [null, {}, { eventId: "nope", emoji: "❤️" }, { eventId: EVENT, emoji: "💩" }, { eventId: EVENT, emoji: "" }, { eventId: EVENT, emoji: "👍👍" }, { eventId: EVENT }, { emoji: "👍" }, { eventId: [EVENT], emoji: "👍" }]) {
      expect((await toggleReactionAction(bad)).ok, JSON.stringify(bad)).toBe(false);
    }
    expect(state.calls).toEqual([]);
  });

  it("says an item is gone when the database says not found, and slow down when asked too fast", async () => {
    state.answer = { data: null, error: { code: "P0002", message: "event_not_found" } };
    expect(await toggleReactionAction({ eventId: EVENT, emoji: "❤️" })).toMatchObject({ ok: false, error: { code: "not_found", message: "That item is no longer there." } });
    state.answer = { data: null, error: { code: "54000", message: "rate_limited" } };
    expect(await toggleReactionAction({ eventId: EVENT, emoji: "❤️" })).toMatchObject({ ok: false, error: { code: "rate_limited" } });
  });

  it("gives each database refusal its own plain sentence", async () => {
    state.answer = { data: null, error: { code: "22023", message: "invalid_emoji" } };
    expect(await toggleReactionAction({ eventId: EVENT, emoji: "❤️" })).toMatchObject({ ok: false, error: { code: "validation_failed", message: "That reaction is not available." } });
    state.answer = { data: null, error: { code: "22023", message: "invalid_filter" } };
    expect(await loadFeedPageAction({ filter: "all", cursor: null })).toMatchObject({ ok: false, error: { message: expect.stringContaining("The feed could not be loaded") } });
  });

  it("is unavailable when the answer is not understood", async () => {
    state.answer = { data: { weird: 1 }, error: null };
    expect(await toggleReactionAction({ eventId: EVENT, emoji: "❤️" })).toMatchObject({ ok: false, error: { code: "unavailable" } });
  });
});

describe("removing your own item", () => {
  it("sends only the item", async () => {
    expect(await hideActivityAction({ eventId: EVENT, actorId: "someone-else" })).toEqual({ ok: true, data: undefined });
    expect(state.calls).toStrictEqual([{ name: "hide_my_activity", args: { p_event: EVENT } }]);
  });

  it("refuses something that is not an item id, and reports an item that is not yours as gone", async () => {
    for (const bad of [null, {}, { eventId: "nope" }, { eventId: 5 }, "x"]) expect((await hideActivityAction(bad)).ok, JSON.stringify(bad)).toBe(false);
    expect(state.calls).toEqual([]);
    state.answer = { data: null, error: { code: "P0002", message: "event_not_found" } };
    expect(await hideActivityAction({ eventId: EVENT })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});
