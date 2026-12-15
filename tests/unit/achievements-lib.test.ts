import { describe, expect, it } from "vitest";

import { parseAchievements, parseUnseen } from "@/lib/achievements/parse";
import { RARITY_COLOR, RARITY_LABEL, collectionOrder, filterByCategory, historyOrder, isUnlocked, progressPercent, progressText, summarize } from "@/lib/achievements/present";
import { ACHIEVEMENT_CATEGORIES, RARITIES, type AchievementItem } from "@/lib/achievements/types";
import { parsePublicProfile } from "@/lib/social/public-profile";

const URL_ = "https://project.supabase.co";
const ID = "11111111-1111-4111-8111-111111111111";

const row = (over: Record<string, unknown> = {}) => ({
  code: "social_butterfly",
  name: "Social Butterfly",
  description: "Make five friends.",
  category: "social",
  rarity: "common",
  target: 5,
  unit: "friends",
  progress: 3,
  unlocked_at: null,
  seen: false,
  ...over,
});

const item = (over: Partial<AchievementItem> = {}): AchievementItem => ({
  code: "a_code",
  name: "Name",
  description: "Description.",
  category: "social",
  rarity: "common",
  target: 5,
  unit: "friends",
  progress: 0,
  unlockedAt: null,
  seen: false,
  ...over,
});

describe("reading your achievements", () => {
  it("turns the database answer into what the screens use, with progress never past the target", () => {
    const parsed = parseAchievements({ items: [row(), row({ code: "first_listen", name: "First Listen", target: 1, unit: "listening session", progress: 9, unlocked_at: "2026-12-14T10:00:00Z", seen: true, category: "listening" })] });
    expect(parsed).toEqual([
      { code: "social_butterfly", name: "Social Butterfly", description: "Make five friends.", category: "social", rarity: "common", target: 5, unit: "friends", progress: 3, unlockedAt: null, seen: false },
      { code: "first_listen", name: "First Listen", description: "Make five friends.", category: "listening", rarity: "common", target: 1, unit: "listening session", progress: 1, unlockedAt: "2026-12-14T10:00:00Z", seen: true },
    ]);
  });

  it("reads numbers sent as text, and skips a row that does not fit instead of drawing it half", () => {
    const parsed = parseAchievements({ items: [row({ target: "5", progress: "2" }), row({ code: "Bad Code" }), row({ category: "mystery" }), row({ rarity: "mythic" }), row({ target: 0 }), row({ progress: -1 }), row({ name: "" }), null, "x"] });
    expect(parsed).toHaveLength(1);
    expect(parsed![0]).toMatchObject({ target: 5, progress: 2 });
  });

  it("gives nothing at all for an answer that is not a list of items", () => {
    for (const bad of [null, undefined, "x", 5, [], {}, { items: "no" }, { items: {} }]) expect(parseAchievements(bad), JSON.stringify(bad)).toBeNull();
    expect(parseAchievements({ items: [] })).toEqual([]);
  });

  it("reads the unlocks you have not seen yet, and nothing odd", () => {
    const unseen = { code: "first_listen", name: "First Listen", description: "d", category: "listening", rarity: "common", unlocked_at: "2026-12-14T10:00:00Z" };
    expect(parseUnseen([unseen, { ...unseen, code: "x" }, { ...unseen, rarity: "legendary" }, { ...unseen, unlocked_at: null }, null])).toEqual([
      { code: "first_listen", name: "First Listen", description: "d", category: "listening", rarity: "common", unlockedAt: "2026-12-14T10:00:00Z" },
    ]);
    for (const bad of [null, undefined, {}, "x", 5]) expect(parseUnseen(bad)).toEqual([]);
  });
});

describe("how it is worded and ordered", () => {
  it("says how far along, in whole words", () => {
    expect(progressText(item({ progress: 3, target: 5, unit: "friends" }))).toBe("3 of 5 friends");
    expect(progressText(item({ progress: 0, target: 1, unit: "room created" }))).toBe("0 of 1 room created");
  });

  it("gives a whole percent between 0 and 100", () => {
    expect(progressPercent(item({ progress: 0, target: 5 }))).toBe(0);
    expect(progressPercent(item({ progress: 1, target: 3 }))).toBe(33);
    expect(progressPercent(item({ progress: 2, target: 3 }))).toBe(67);
    expect(progressPercent(item({ progress: 9, target: 5 }))).toBe(100);
    expect(progressPercent(item({ progress: 1, target: 0 }))).toBe(0);
  });

  it("puts the earned ones first, newest first, then the rest in their usual order", () => {
    const items = [
      item({ code: "a" }),
      item({ code: "b", unlockedAt: "2026-12-10T00:00:00Z" }),
      item({ code: "c" }),
      item({ code: "d", unlockedAt: "2026-12-12T00:00:00Z" }),
    ];
    expect(collectionOrder(items).map((entry) => entry.code)).toEqual(["d", "b", "a", "c"]);
    expect(historyOrder(items).map((entry) => entry.code)).toEqual(["d", "b"]);
    expect(historyOrder([item({ code: "z", unlockedAt: "2026-12-10T00:00:00Z" }), item({ code: "y", unlockedAt: "2026-12-10T00:00:00Z" })]).map((entry) => entry.code)).toEqual(["y", "z"]);
  });

  it("counts what is unlocked, in all, and not yet seen", () => {
    const items = [item({ code: "a", unlockedAt: "2026-12-10T00:00:00Z", seen: true }), item({ code: "b", unlockedAt: "2026-12-11T00:00:00Z" }), item({ code: "c" })];
    expect(summarize(items)).toEqual({ unlocked: 2, total: 3, unseen: 1 });
    expect(summarize([])).toEqual({ unlocked: 0, total: 0, unseen: 0 });
    expect(isUnlocked(items[0]!)).toBe(true);
    expect(isUnlocked(items[2]!)).toBe(false);
  });

  it("filters by category without changing the order", () => {
    const items = [item({ code: "a", category: "social" }), item({ code: "b", category: "rooms" }), item({ code: "c", category: "social" })];
    expect(filterByCategory(items, "social").map((entry) => entry.code)).toEqual(["a", "c"]);
    expect(filterByCategory(items, "voice")).toEqual([]);
    expect(filterByCategory(items, "all")).toHaveLength(3);
  });

  it("has a word and a colour for every rarity and every category", () => {
    for (const rarity of RARITIES) {
      expect(RARITY_LABEL[rarity].length).toBeGreaterThan(2);
      expect(RARITY_COLOR[rarity].ring).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(new Set(RARITIES.map((rarity) => RARITY_COLOR[rarity].ring)).size).toBe(RARITIES.length);
    expect(ACHIEVEMENT_CATEGORIES).toHaveLength(5);
  });
});

describe("badges on a profile", () => {
  const person = { id: ID, username: "alice", display_name: "Alice", avatar_path: null };
  const full = (over: Record<string, unknown> = {}) => ({
    limited: false,
    ...person,
    cover_path: null,
    bio: null,
    favorite_genres: [],
    listening_interests: [],
    created_at: "2026-12-14T10:00:00Z",
    relationship: "friend",
    friendship_id: null,
    following: false,
    followed_by: false,
    can_follow: false,
    counts: { friends: 1, followers: 0, following: 0 },
    mutual: { count: 0, people: [] },
    artists: null,
    recent: null,
    privacy: null,
    ...over,
  });
  const badge = { code: "first_listen", name: "First Listen", category: "listening", rarity: "common", unlocked_at: "2026-12-14T10:00:00Z" };

  it("are read with their count, or are null when the owner does not share them", () => {
    expect(parsePublicProfile(full({ achievements: [badge], achievement_count: 5 }), URL_)).toMatchObject({
      achievements: [{ code: "first_listen", name: "First Listen", category: "listening", rarity: "common", unlockedAt: "2026-12-14T10:00:00Z" }],
      achievementCount: 5,
    });
    expect(parsePublicProfile(full({ achievements: null, achievement_count: null }), URL_)).toMatchObject({ achievements: null, achievementCount: null });
    expect(parsePublicProfile(full(), URL_)).toMatchObject({ achievements: null, achievementCount: null });
    expect(parsePublicProfile(full({ achievements: [], achievement_count: 0 }), URL_)).toMatchObject({ achievements: [], achievementCount: 0 });
  });

  it("fall back to the list length when the count is missing, and refuse badges that do not fit", () => {
    expect(parsePublicProfile(full({ achievements: [badge, { ...badge, code: "social_butterfly" }] }), URL_)).toMatchObject({ achievementCount: 2 });
    expect(parsePublicProfile(full({ achievements: [{ ...badge, rarity: "mythic" }] }), URL_)).toBeNull();
    expect(parsePublicProfile(full({ achievements: [{ ...badge, code: "Bad Code" }] }), URL_)).toBeNull();
    expect(parsePublicProfile(full({ achievements: "all of them" }), URL_)).toBeNull();
  });

  it("include your own fourth privacy choice on your own profile", () => {
    const own = parsePublicProfile(full({ relationship: "self", privacy: { profile_visibility: "everyone", artists_visibility: "friends", history_visibility: "nobody", achievements_visibility: "everyone" } }), URL_);
    expect(own).toMatchObject({ privacy: { achievementsVisibility: "everyone" } });
  });
});
