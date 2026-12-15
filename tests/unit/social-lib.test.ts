import { describe, expect, it } from "vitest";

import { describeReach, losesFollowers, parsePrivacy, PRIVATE_DEFAULTS, privacyInputSchema } from "@/lib/social/privacy";
import { isOwnProfileCoverPath, profileCoverObjectPath, profileCoverPublicUrl } from "@/lib/social/profile-cover";
import { parseBlockRows, parseFollowRows, parsePublicProfile, parseUsernameParam } from "@/lib/social/public-profile";
import { isNotSetUp, socialFailure } from "@/lib/social/failures";
import { followListSchema, userIdSchema } from "@/lib/social/schemas";

const URL_ = "https://project.supabase.co";
const ID = "11111111-1111-4111-8111-111111111111";
const ID_2 = "22222222-2222-4222-8222-222222222222";
const FILE = "0b7e3c1a-5d2f-4c8e-9a61-3f4d5e6a7b8c";
const ARTIST = "4Z8W4fKeB5YxbusRsdQVPb";

const person = (over: Record<string, unknown> = {}) => ({ id: ID, username: "alice", display_name: "Alice", avatar_path: null, ...over });

const full = (over: Record<string, unknown> = {}) => ({
  limited: false,
  ...person(),
  cover_path: null,
  bio: "hello",
  favorite_genres: ["jazz"],
  listening_interests: ["focus"],
  created_at: "2026-12-14T10:00:00Z",
  relationship: "none",
  friendship_id: null,
  following: false,
  followed_by: false,
  can_follow: true,
  counts: { friends: 2, followers: 3, following: 4 },
  mutual: { count: 1, people: [person({ id: ID_2, username: "bob", display_name: "Bob" })] },
  artists: null,
  recent: null,
  privacy: null,
  ...over,
});

describe("reading a profile answer", () => {
  it("builds picture addresses from stored paths and keeps nothing else raw", () => {
    const parsed = parsePublicProfile(full({ avatar_path: `${ID}/${FILE}.webp`, cover_path: `${ID}/${FILE}.jpg` }), URL_);
    expect(parsed).toMatchObject({
      limited: false,
      id: ID,
      username: "alice",
      displayName: "Alice",
      avatarUrl: `${URL_}/storage/v1/object/public/avatars/${ID}/${FILE}.webp`,
      coverUrl: `${URL_}/storage/v1/object/public/profile-covers/${ID}/${FILE}.jpg`,
      bio: "hello",
      favoriteGenres: ["jazz"],
      listeningInterests: ["focus"],
      relationship: "none",
      counts: { friends: 2, followers: 3, following: 4 },
    });
    expect(parsed && !parsed.limited ? parsed.mutual.people[0] : null).toEqual({ id: ID_2, username: "bob", displayName: "Bob", avatarUrl: null });
  });

  it("turns missing optional parts into empty ones", () => {
    const parsed = parsePublicProfile(full({ bio: null, favorite_genres: null, listening_interests: null }), URL_);
    expect(parsed).toMatchObject({ bio: "", favoriteGenres: [], listeningInterests: [], coverUrl: null, avatarUrl: null });
  });

  it("keeps 'hidden' (null) different from 'shared but empty' ([])", () => {
    expect(parsePublicProfile(full({ artists: null, recent: null }), URL_)).toMatchObject({ artistIds: null, recent: null });
    expect(parsePublicProfile(full({ artists: [], recent: [] }), URL_)).toMatchObject({ artistIds: [], recent: [] });
    expect(parsePublicProfile(full({ artists: [ARTIST], recent: [{ provider: "youtube", id: "dQw4w9WgXcQ", played_at: "2026-12-14T10:00:00Z" }] }), URL_)).toMatchObject({
      artistIds: [ARTIST],
      recent: [{ provider: "youtube", id: "dQw4w9WgXcQ", playedAt: "2026-12-14T10:00:00Z" }],
    });
  });

  it("reads counts that arrive as text (big numbers) and refuses negative ones", () => {
    expect(parsePublicProfile(full({ counts: { friends: "2", followers: "3", following: "4" } }), URL_)).toMatchObject({ counts: { friends: 2, followers: 3, following: 4 } });
    expect(parsePublicProfile(full({ counts: { friends: -1, followers: 0, following: 0 } }), URL_)).toBeNull();
  });

  it("shows your own settings only on your own profile", () => {
    const privacy = { profile_visibility: "everyone", artists_visibility: "friends", history_visibility: "nobody" };
    expect(parsePublicProfile(full({ relationship: "self", privacy }), URL_)).toMatchObject({ privacy: { profileVisibility: "everyone", artistsVisibility: "friends", historyVisibility: "nobody" } });
    // even if the database ever sent them for someone else, they are dropped
    expect(parsePublicProfile(full({ relationship: "friend", privacy }), URL_)).toMatchObject({ privacy: null });
  });

  it("reads the limited card, with only a name, a picture and the request", () => {
    const parsed = parsePublicProfile({ limited: true, ...person({ avatar_path: `${ID}/${FILE}.png` }), relationship: "pending_in", friendship_id: ID_2, bio: "should never be here" }, URL_);
    expect(parsed).toEqual({
      limited: true,
      id: ID,
      username: "alice",
      displayName: "Alice",
      avatarUrl: `${URL_}/storage/v1/object/public/avatars/${ID}/${FILE}.png`,
      relationship: "pending_in",
      friendshipId: ID_2,
    });
  });

  it("refuses anything that does not have the exact shape", () => {
    for (const bad of [
      null,
      undefined,
      "profile",
      42,
      [],
      {},
      { limited: true },
      { limited: true, ...person(), relationship: "stranger", friendship_id: null },
      full({ id: "not-a-uuid" }),
      full({ relationship: "owner" }),
      full({ username: "" }),
      full({ following: "yes" }),
      full({ artists: ["too-short"] }),
      full({ artists: [`${ARTIST}!`] }),
      full({ recent: [{ provider: "tidal", id: "x", played_at: "now" }] }),
      full({ mutual: { count: 1 } }),
      full({ counts: null }),
    ]) {
      expect(parsePublicProfile(bad, URL_), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe("reading the follow and block lists", () => {
  it("maps good rows and skips the ones that do not fit", () => {
    const rows = [
      { user_id: ID, username: "alice", display_name: "Alice", avatar_path: null, followed_at: "2026-12-14T10:00:00Z", is_friend: true },
      { user_id: "bad", username: "x", display_name: "X", avatar_path: null, followed_at: "now", is_friend: false },
      { user_id: ID_2, username: "bob", display_name: "Bob", avatar_path: `${ID_2}/${FILE}.png`, followed_at: "2026-12-13T10:00:00Z", is_friend: false },
      null,
      "text",
    ];
    const people = parseFollowRows(rows, URL_);
    expect(people.map((p) => p.id)).toEqual([ID, ID_2]);
    expect(people[0]).toMatchObject({ displayName: "Alice", isFriend: true, followedAt: "2026-12-14T10:00:00Z" });
    expect(people[1]?.avatarUrl).toBe(`${URL_}/storage/v1/object/public/avatars/${ID_2}/${FILE}.png`);
    expect(parseFollowRows(null, URL_)).toEqual([]);
    expect(parseFollowRows({}, URL_)).toEqual([]);
  });

  it("maps blocked people the same way", () => {
    const blocked = parseBlockRows([{ user_id: ID, username: "alice", display_name: "Alice", avatar_path: null, blocked_at: "2026-12-14T10:00:00Z" }, { user_id: 5 }], URL_);
    expect(blocked).toEqual([{ id: ID, username: "alice", displayName: "Alice", avatarUrl: null, blockedAt: "2026-12-14T10:00:00Z" }]);
    expect(parseBlockRows(undefined, URL_)).toEqual([]);
  });
});

describe("the username in a profile address", () => {
  it("accepts plain names, any capitals, a leading @ and encoded characters", () => {
    expect(parseUsernameParam("alice")).toBe("alice");
    expect(parseUsernameParam("Alice_01")).toBe("alice_01");
    expect(parseUsernameParam("%40alice")).toBe("alice");
    expect(parseUsernameParam("@alice")).toBe("alice");
    expect(parseUsernameParam("a_b")).toBe("a_b");
    expect(parseUsernameParam("x".repeat(24))).toBe("x".repeat(24));
  });

  it("refuses anything that could not be a username, so nothing odd reaches the database", () => {
    for (const bad of ["", "ab", "x".repeat(25), "al ice", "alice/..", "alice%2F..", "%E0%A4%A", "a-b-c", "alice.", "ali\u0000ce", "<script>", "ａｌｉｃｅ", "%", "%%", "@@alice"]) {
      expect(parseUsernameParam(bad), bad).toBeNull();
    }
  });
});

describe("privacy choices", () => {
  it("are read from the database answer, or not at all", () => {
    expect(parsePrivacy({ profile_visibility: "everyone", artists_visibility: "nobody", history_visibility: "friends" })).toEqual({ profileVisibility: "everyone", artistsVisibility: "nobody", historyVisibility: "friends", achievementsVisibility: null, activityVisibility: null });
    expect(parsePrivacy({ profile_visibility: "everyone", artists_visibility: "nobody", history_visibility: "friends", achievements_visibility: "everyone" })?.achievementsVisibility).toBe("everyone");
    expect(parsePrivacy({ profile_visibility: "everyone", artists_visibility: "nobody", history_visibility: "friends", activity_visibility: "nobody" })?.activityVisibility).toBe("nobody");
    expect(parsePrivacy({ profile_visibility: "everyone", artists_visibility: "nobody", history_visibility: "friends", activity_visibility: "private" })).toBeNull();
    expect(parsePrivacy({ profile_visibility: "everyone", artists_visibility: "nobody", history_visibility: "friends", achievements_visibility: "private" })).toBeNull();
    for (const bad of [null, {}, { profile_visibility: "everyone" }, { profile_visibility: "nobody", artists_visibility: "friends", history_visibility: "friends" }, { profile_visibility: "friends", artists_visibility: "private", history_visibility: "friends" }]) {
      expect(parsePrivacy(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it("accept only the words each setting allows", () => {
    expect(privacyInputSchema.safeParse({ profileVisibility: "private", artistsVisibility: "nobody", historyVisibility: "nobody" }).success).toBe(true);
    expect(privacyInputSchema.safeParse({ profileVisibility: "nobody", artistsVisibility: "nobody", historyVisibility: "nobody" }).success).toBe(false);
    expect(privacyInputSchema.safeParse({ profileVisibility: "everyone", artistsVisibility: "private", historyVisibility: "nobody" }).success).toBe(false);
    expect(privacyInputSchema.safeParse({ profileVisibility: "everyone", artistsVisibility: "everyone" }).success).toBe(false);
    // the fourth choice is optional (a server without the update does not have it) but, when given, must be on the list
    expect(privacyInputSchema.safeParse({ profileVisibility: "everyone", artistsVisibility: "everyone", historyVisibility: "everyone", achievementsVisibility: null }).success).toBe(true);
    expect(privacyInputSchema.safeParse({ profileVisibility: "everyone", artistsVisibility: "everyone", historyVisibility: "everyone", achievementsVisibility: "nobody" }).success).toBe(true);
    expect(privacyInputSchema.safeParse({ profileVisibility: "everyone", artistsVisibility: "everyone", historyVisibility: "everyone", achievementsVisibility: "private" }).success).toBe(false);
    // so is the fifth (who sees your activity)
    expect(privacyInputSchema.safeParse({ profileVisibility: "everyone", artistsVisibility: "everyone", historyVisibility: "everyone", activityVisibility: null }).success).toBe(true);
    expect(privacyInputSchema.safeParse({ profileVisibility: "everyone", artistsVisibility: "everyone", historyVisibility: "everyone", activityVisibility: "everyone" }).success).toBe(true);
    expect(privacyInputSchema.safeParse({ profileVisibility: "everyone", artistsVisibility: "everyone", historyVisibility: "everyone", activityVisibility: "private" }).success).toBe(false);
    expect(privacyInputSchema.safeParse({ profileVisibility: "everyone", artistsVisibility: "everyone", historyVisibility: "everyone", extra: 1 }).success).toBe(true);
  });

  it("start private", () => {
    expect(PRIVATE_DEFAULTS).toEqual({ profileVisibility: "friends", artistsVisibility: "friends", historyVisibility: "nobody", achievementsVisibility: "friends", activityVisibility: "friends" });
  });

  it("warn only when leaving Everyone", () => {
    expect(losesFollowers("everyone", "friends")).toBe(true);
    expect(losesFollowers("everyone", "private")).toBe(true);
    expect(losesFollowers("everyone", "everyone")).toBe(false);
    expect(losesFollowers("friends", "private")).toBe(false);
    expect(losesFollowers("friends", "everyone")).toBe(false);
  });

  it("are described in plain words", () => {
    expect(describeReach({ ...PRIVATE_DEFAULTS, profileVisibility: "everyone" })).toMatch(/Public/);
    expect(describeReach(PRIVATE_DEFAULTS)).toBe("Friends only");
    expect(describeReach({ ...PRIVATE_DEFAULTS, profileVisibility: "private" })).toBe("Only you");
  });
});

describe("cover picture paths", () => {
  it("are built inside the owner's folder and recognised only in that exact shape", () => {
    const path = profileCoverObjectPath(ID, FILE, "webp");
    expect(path).toBe(`${ID}/${FILE}.webp`);
    expect(isOwnProfileCoverPath(ID, path)).toBe(true);
    expect(isOwnProfileCoverPath(ID_2, path)).toBe(false);
    for (const bad of [`${ID}/${FILE}.gif`, `${ID}/../${FILE}.png`, `${ID}/x.png`, `/${ID}/${FILE}.png`, `${ID}/${FILE}.png/more`, `${ID}/${FILE}.PNG`, `${ID}/sub/${FILE}.png`, ""]) {
      expect(isOwnProfileCoverPath(ID, bad), bad).toBe(false);
    }
  });

  it("get a public address that escapes odd characters and is null without a path", () => {
    expect(profileCoverPublicUrl(`${URL_}/`, `${ID}/${FILE}.jpg`)).toBe(`${URL_}/storage/v1/object/public/profile-covers/${ID}/${FILE}.jpg`);
    expect(profileCoverPublicUrl(URL_, "a b/c?d.png")).toBe(`${URL_}/storage/v1/object/public/profile-covers/a%20b/c%3Fd.png`);
    expect(profileCoverPublicUrl(URL_, null)).toBeNull();
  });
});

describe("what goes into an action", () => {
  it("must be a real id", () => {
    expect(userIdSchema.safeParse({ userId: ID }).success).toBe(true);
    for (const bad of [{}, { userId: "x" }, { userId: 5 }, { userId: `${ID}'; drop table x;--` }, null, "x"]) expect(userIdSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    expect(followListSchema.safeParse({ kind: "followers" }).success).toBe(true);
    expect(followListSchema.safeParse({ kind: "following" }).success).toBe(true);
    expect(followListSchema.safeParse({ kind: "friends" }).success).toBe(false);
  });
});

describe("the sentence for each refusal", () => {
  const sentence = (message: string, code?: string) => {
    const failure = socialFailure({ message, code }, "fallback sentence");
    return { code: failure.error.code, message: failure.error.message };
  };

  it("explains the social refusals in plain words", () => {
    expect(sentence("follow_not_allowed")).toMatchObject({ code: "forbidden", message: expect.stringMatching(/not open to followers/) });
    expect(sentence("cannot_follow_self").message).toMatch(/cannot follow yourself/);
    expect(sentence("cannot_block_self").message).toMatch(/cannot block yourself/);
    expect(sentence("too_many_follows").message).toMatch(/500/);
    expect(sentence("too_many_blocks").message).toMatch(/200/);
    expect(sentence("invalid_privacy").code).toBe("validation_failed");
    expect(sentence("user_not_found").code).toBe("not_found");
  });

  it("explains a rate limit and a server that has not had the update", () => {
    expect(sentence("rate_limited", "54000")).toMatchObject({ code: "rate_limited" });
    expect(sentence("anything", "54000").code).toBe("rate_limited");
    for (const code of ["PGRST202", "42883", "42P01", "42703"]) expect(sentence("x", code)).toMatchObject({ code: "unavailable", message: expect.stringMatching(/not available yet/) });
    expect(sentence("Could not find the function public.get_profile").code).toBe("unavailable");
  });

  it("falls back to the friends sentences, then to the caller's own sentence, and never shows raw text", () => {
    expect(sentence("already_friends").message).toMatch(/already friends/);
    expect(sentence("some raw database text with secrets").message).toBe("fallback sentence");
    expect(sentence("some raw database text with secrets").message).not.toContain("secrets");
    expect(sentence("not_signed_in").code).toBe("unauthenticated");
  });

  it("knows when the update is missing", () => {
    expect(isNotSetUp(null)).toBe(false);
    expect(isNotSetUp(undefined)).toBe(false);
    expect(isNotSetUp({ code: "23505", message: "duplicate" })).toBe(false);
    expect(isNotSetUp({ code: "PGRST202" })).toBe(true);
  });
});
