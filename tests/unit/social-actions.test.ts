/**
 * The follow, block and privacy actions, called as real functions with the login
 * and the database replaced by fakes. Proves: who is asking is checked first, the
 * input is checked again, the right database function is called with only the
 * right values, refusals become plain sentences, and nothing raw comes back.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  member: { userId: "aaaaaaaa-0000-4000-8000-000000000001" } as { userId: string } | { failure: { ok: false; error: { code: string; message: string } } },
  calls: [] as { name: string; args: Record<string, unknown> }[],
  answer: { data: null as unknown, error: null as null | { code?: string; message?: string } },
}));

vi.mock("@/config/env.public", () => ({ getSupabasePublicConfig: () => ({ url: "https://p.supabase.co", publishableKey: "pk" }), isSupabaseConfigured: () => true }));
vi.mock("@/features/library/require-member", () => ({ requireMember: async () => state.member }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    rpc: async (name: string, args: Record<string, unknown>) => {
      state.calls.push({ name, args });
      return state.answer;
    },
  }),
}));

import { blockUserAction, followUserAction, listFollowsAction, setPrivacyAction, unblockUserAction, unfollowUserAction } from "@/features/social/actions";

const ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  state.member = { userId: "aaaaaaaa-0000-4000-8000-000000000001" };
  state.calls = [];
  state.answer = { data: null, error: null };
});

const cases = [
  ["follow", followUserAction, "follow_user"],
  ["unfollow", unfollowUserAction, "unfollow_user"],
  ["block", blockUserAction, "block_user"],
  ["unblock", unblockUserAction, "unblock_user"],
] as const;

describe.each(cases)("%s", (_label, action, fn) => {
  it("calls only its database function, with only the person's id", async () => {
    const result = await action({ userId: ID, role: "admin", extra: 1 });
    expect(result.ok).toBe(true);
    expect(state.calls).toEqual([{ name: fn, args: { p_user: ID } }]);
  });

  it("refuses an id that is not an id, without asking the database", async () => {
    for (const bad of [{}, { userId: "x" }, { userId: `${ID}--` }, null, "x", { userId: 5 }]) {
      const result = await action(bad);
      expect(result.ok, JSON.stringify(bad)).toBe(false);
    }
    expect(state.calls).toEqual([]);
  });

  it("stops at once for someone who is not signed in or is going too fast", async () => {
    state.member = { failure: { ok: false, error: { code: "unauthenticated", message: "Your session has ended. Sign in again to continue." } } };
    const result = await action({ userId: ID });
    expect(result).toMatchObject({ ok: false, error: { code: "unauthenticated" } });
    expect(state.calls).toEqual([]);
  });

  it("turns a database refusal into a sentence and hides the raw text", async () => {
    state.answer = { data: null, error: { code: "XX000", message: "relation public.user_secret does not exist at character 14" } };
    const result = await action({ userId: ID });
    expect(result).toMatchObject({ ok: false });
    expect(JSON.stringify(result)).not.toContain("user_secret");
  });
});

describe("follow refusals", () => {
  it("says a profile is not open to followers", async () => {
    state.answer = { data: null, error: { code: "42501", message: "follow_not_allowed" } };
    expect(await followUserAction({ userId: ID })).toMatchObject({ ok: false, error: { code: "forbidden", message: expect.stringMatching(/not open to followers/) } });
  });
  it("says the limit has been reached", async () => {
    state.answer = { data: null, error: { code: "54000", message: "too_many_follows" } };
    expect(await followUserAction({ userId: ID })).toMatchObject({ ok: false, error: { message: expect.stringMatching(/500/) } });
  });
  it("says to slow down", async () => {
    state.answer = { data: null, error: { code: "54000", message: "rate_limited" } };
    expect(await followUserAction({ userId: ID })).toMatchObject({ ok: false, error: { code: "rate_limited" } });
  });
  it("says a blocked or missing person cannot be found", async () => {
    state.answer = { data: null, error: { code: "P0002", message: "user_not_found" } };
    expect(await followUserAction({ userId: ID })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});

describe("saving privacy", () => {
  const input = { profileVisibility: "everyone", artistsVisibility: "friends", historyVisibility: "nobody" };
  const saved = { profile_visibility: "everyone", artists_visibility: "friends", history_visibility: "nobody" };

  it("sends the three choices and returns what the database now holds", async () => {
    state.answer = { data: saved, error: null };
    const result = await setPrivacyAction(input);
    expect(result).toEqual({ ok: true, data: { profileVisibility: "everyone", artistsVisibility: "friends", historyVisibility: "nobody", achievementsVisibility: null, activityVisibility: null } });
    expect(state.calls).toEqual([{ name: "set_my_privacy", args: { p_profile: "everyone", p_artists: "friends", p_history: "nobody" } }]);
  });

  it("sends the fourth choice only when it was given, and returns what the database holds", async () => {
    state.answer = { data: { ...saved, achievements_visibility: "nobody" }, error: null };
    const result = await setPrivacyAction({ ...input, achievementsVisibility: "nobody" });
    expect(result).toMatchObject({ ok: true, data: { achievementsVisibility: "nobody" } });
    expect(state.calls).toEqual([{ name: "set_my_privacy", args: { p_profile: "everyone", p_artists: "friends", p_history: "nobody", p_achievements: "nobody" } }]);
    state.calls = [];
    await setPrivacyAction({ ...input, achievementsVisibility: null });
    expect(state.calls[0]!.args).not.toHaveProperty("p_achievements");
    expect((await setPrivacyAction({ ...input, achievementsVisibility: "private" })).ok).toBe(false);
  });

  it("sends the fifth choice (who sees your activity) only when it was given, and returns what the database holds", async () => {
    state.answer = { data: { ...saved, achievements_visibility: "friends", activity_visibility: "everyone" }, error: null };
    const result = await setPrivacyAction({ ...input, achievementsVisibility: "friends", activityVisibility: "everyone" });
    expect(result).toMatchObject({ ok: true, data: { activityVisibility: "everyone" } });
    expect(state.calls).toEqual([{ name: "set_my_privacy", args: { p_profile: "everyone", p_artists: "friends", p_history: "nobody", p_achievements: "friends", p_activity: "everyone" } }]);
    state.calls = [];
    await setPrivacyAction({ ...input, achievementsVisibility: "friends", activityVisibility: null });
    expect(state.calls[0]!.args).not.toHaveProperty("p_activity");
    state.calls = [];
    await setPrivacyAction(input);
    expect(state.calls[0]!.args).not.toHaveProperty("p_activity");
    expect((await setPrivacyAction({ ...input, activityVisibility: "private" })).ok).toBe(false);
  });

  it("returns the database's answer, not the browser's, when they differ", async () => {
    state.answer = { data: { profile_visibility: "friends", artists_visibility: "friends", history_visibility: "nobody" }, error: null };
    expect(await setPrivacyAction(input)).toMatchObject({ ok: true, data: { profileVisibility: "friends" } });
  });

  it("refuses a value that is not on the list without asking the database", async () => {
    for (const bad of [{ ...input, profileVisibility: "nobody" }, { ...input, artistsVisibility: "private" }, { profileVisibility: "everyone" }, null, "x"]) {
      expect((await setPrivacyAction(bad)).ok, JSON.stringify(bad)).toBe(false);
    }
    expect(state.calls).toEqual([]);
  });

  it("fails plainly when the database answer is not understood", async () => {
    state.answer = { data: { nonsense: true }, error: null };
    expect(await setPrivacyAction(input)).toMatchObject({ ok: false, error: { code: "internal" } });
  });

  it("explains a database refusal", async () => {
    state.answer = { data: null, error: { code: "22023", message: "invalid_privacy" } };
    expect(await setPrivacyAction(input)).toMatchObject({ ok: false, error: { message: expect.stringMatching(/not allowed/) } });
  });
});

describe("listing your followers", () => {
  const row = { user_id: ID, username: "alice", display_name: "Alice", avatar_path: null, followed_at: "2026-12-14T10:00:00Z", is_friend: false };

  it("asks for the right list and keeps only well-formed rows", async () => {
    state.answer = { data: [row, { user_id: "bad" }], error: null };
    const result = await listFollowsAction({ kind: "followers" });
    expect(result).toEqual({ ok: true, data: { people: [{ id: ID, username: "alice", displayName: "Alice", avatarUrl: null, followedAt: "2026-12-14T10:00:00Z", isFriend: false }] } });
    expect(state.calls).toEqual([{ name: "list_my_follows", args: { p_kind: "followers" } }]);
  });

  it("refuses any list that is not followers or following", async () => {
    expect((await listFollowsAction({ kind: "everyone" })).ok).toBe(false);
    expect((await listFollowsAction({})).ok).toBe(false);
    expect(state.calls).toEqual([]);
  });
});
