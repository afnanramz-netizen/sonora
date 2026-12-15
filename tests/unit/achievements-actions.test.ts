/**
 * The two reveal actions, called as real functions with the login and the database
 * replaced by fakes. Proves: who is asking is checked first, input is checked
 * again, only the right database function is called with only the right values,
 * answers are cleaned, and nothing here can unlock or claim anything.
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

import { getUnseenAchievementsAction, markAchievementsSeenAction } from "@/features/achievements/actions";

const unseen = { code: "first_listen", name: "First Listen", description: "d", category: "listening", rarity: "common", unlocked_at: "2026-12-14T10:00:00Z" };

beforeEach(() => {
  state.member = { userId: "aaaaaaaa-0000-4000-8000-000000000001" };
  state.calls = [];
  state.answer = { data: null, error: null };
});

describe("looking for unlocks you have not seen", () => {
  it("asks only for the unseen list and returns it cleaned", async () => {
    state.answer = { data: [unseen, { ...unseen, code: "x" }, { ...unseen, rarity: "legendary" }], error: null };
    const result = await getUnseenAchievementsAction();
    expect(result).toEqual({ ok: true, data: { items: [{ code: "first_listen", name: "First Listen", description: "d", category: "listening", rarity: "common", unlockedAt: "2026-12-14T10:00:00Z" }] } });
    expect(state.calls).toEqual([{ name: "get_unseen_achievements", args: undefined }]);
  });

  it("answers an empty list when there is nothing, or the answer is not understood", async () => {
    state.answer = { data: [], error: null };
    expect(await getUnseenAchievementsAction()).toEqual({ ok: true, data: { items: [] } });
    state.answer = { data: { nonsense: true }, error: null };
    expect(await getUnseenAchievementsAction()).toEqual({ ok: true, data: { items: [] } });
  });

  it("stops at once for someone who is not signed in", async () => {
    state.member = { failure: { ok: false, error: { code: "unauthenticated", message: "Your session has ended. Sign in again to continue." } } };
    expect(await getUnseenAchievementsAction()).toMatchObject({ ok: false, error: { code: "unauthenticated" } });
    expect(state.calls).toEqual([]);
  });

  it("says plainly when the server has not had the update, and hides raw database text", async () => {
    state.answer = { data: null, error: { code: "PGRST202", message: "Could not find the function public.get_unseen_achievements" } };
    expect(await getUnseenAchievementsAction()).toMatchObject({ ok: false, error: { code: "unavailable" } });
    state.answer = { data: null, error: { code: "XX000", message: "relation secret_table does not exist" } };
    expect(JSON.stringify(await getUnseenAchievementsAction())).not.toContain("secret_table");
  });
});

describe("saying you have seen them", () => {
  it("sends only the codes, and returns how many changed", async () => {
    state.answer = { data: 2, error: null };
    expect(await markAchievementsSeenAction({ codes: ["first_listen", "room_creator"], extra: "x" })).toEqual({ ok: true, data: { marked: 2 } });
    expect(state.calls).toEqual([{ name: "mark_achievements_seen", args: { p_codes: ["first_listen", "room_creator"] } }]);
  });

  it("refuses anything that is not a short list of plain codes, without asking the database", async () => {
    for (const bad of [{}, { codes: [] }, { codes: "first_listen" }, { codes: ["Bad Code"] }, { codes: ["x"] }, { codes: [5] }, { codes: Array.from({ length: 21 }, (_, i) => `code_${i}`) }, { codes: ["a_valid_code", "'; drop table x;--"] }, null, "first_listen"]) {
      expect((await markAchievementsSeenAction(bad)).ok, JSON.stringify(bad)).toBe(false);
    }
    expect(state.calls).toEqual([]);
  });

  it("accepts exactly twenty", async () => {
    state.answer = { data: 0, error: null };
    expect((await markAchievementsSeenAction({ codes: Array.from({ length: 20 }, (_, i) => `code_${i}`) })).ok).toBe(true);
  });

  it("stops for someone who is not signed in, and explains a rate limit", async () => {
    state.member = { failure: { ok: false, error: { code: "unauthenticated", message: "x" } } };
    expect((await markAchievementsSeenAction({ codes: ["first_listen"] })).ok).toBe(false);
    expect(state.calls).toEqual([]);
    state.member = { userId: "aaaaaaaa-0000-4000-8000-000000000001" };
    state.answer = { data: null, error: { code: "54000", message: "rate_limited" } };
    expect(await markAchievementsSeenAction({ codes: ["first_listen"] })).toMatchObject({ ok: false, error: { code: "rate_limited" } });
  });

  it("treats a non-number answer as nothing changed", async () => {
    state.answer = { data: "lots", error: null };
    expect(await markAchievementsSeenAction({ codes: ["first_listen"] })).toEqual({ ok: true, data: { marked: 0 } });
  });
});
