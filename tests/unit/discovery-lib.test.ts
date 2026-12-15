/**
 * The discovery code that needs no database: how a room's tags are tidied and
 * checked (the same rules the SQL enforces), how a search address is read, how the
 * database's answers about rooms and people are checked before any screen sees
 * them, and how each person's "why you are shown" sentences are written. Also keeps
 * the app's lists in step with the migration (a test reads the SQL and compares).
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { genreChoices, joinNames, reasonLines } from "@/lib/people/present";
import { parsePeoplePage } from "@/lib/people/parse";
import type { SuggestedPerson } from "@/lib/people/types";
import { toCommunity, toDiscoverRoom, type DiscoverRow } from "@/lib/rooms/mappers-social";
import {
  DISCOVER_SORTS,
  DISCOVER_SORT_LABEL,
  REPORT_REASONS,
  ROOM_TAGS_MAX,
  isReportReason,
  isValidRoomTag,
  normalizeRoomTag,
  normalizeRoomTags,
} from "@/lib/rooms/settings";
import { reportRoomSchema, roomTagsSchema, updateRoomSettingsSchema } from "@/lib/validation/room-admin";
import { createLiveRoomSchema } from "@/lib/validation/rooms";

const URL_ = "https://p.supabase.co";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("room tags", () => {
  it("are tidied into stored form: trimmed, lower-case, one space between words", () => {
    expect(normalizeRoomTag("  Late   NIGHT ")).toBe("late night");
    expect(normalizeRoomTag("Lo-Fi")).toBe("lo-fi");
    expect(normalizeRoomTag("   ")).toBe("");
    expect(normalizeRoomTags(["Jazz", " jazz ", "", "  ", "LO-FI", "lo-fi", "Late  Night"])).toEqual(["jazz", "lo-fi", "late night"]);
    expect(normalizeRoomTags([])).toEqual([]);
  });

  it("are valid only in stored form and within the limits", () => {
    for (const good of ["jazz", "lo-fi", "late night", "r&b", "k-pop", "ab", "x".repeat(24)]) expect(isValidRoomTag(good), good).toBe(true);
    for (const bad of ["", "a", "Jazz", " jazz", "jazz ", "x".repeat(25), "a<b", "a>b", 'a"b', "a/b", "a\\b", "a\u0007b", "a\nb", "late  night"]) expect(isValidRoomTag(bad), JSON.stringify(bad)).toBe(false);
  });

  it("count characters, not code units", () => {
    expect(isValidRoomTag("🎵".repeat(24))).toBe(true);
    expect(isValidRoomTag("🎵".repeat(25))).toBe(false);
    expect(isValidRoomTag("🎵")).toBe(false); // one character is too short
  });

  it("are checked and tidied by the schema, at most five", () => {
    expect(roomTagsSchema.parse(["Jazz", "LO-FI", "jazz"])).toEqual(["jazz", "lo-fi"]);
    expect(roomTagsSchema.parse([])).toEqual([]);
    expect(roomTagsSchema.safeParse(["a", "b2", "c3"]).success).toBe(false); // "a" is too short
    expect(roomTagsSchema.safeParse(["a1", "b2", "c3", "d4", "e5", "f6"]).success).toBe(false);
    expect(roomTagsSchema.safeParse(["<b>x</b>"]).success).toBe(false);
    expect(roomTagsSchema.safeParse(["x".repeat(30)]).success).toBe(false);
    expect(roomTagsSchema.safeParse("jazz").success).toBe(false);
    expect(roomTagsSchema.safeParse([5]).success).toBe(false);
    expect(roomTagsSchema.safeParse(Array.from({ length: 20 }, (_, i) => `t${i}`)).success).toBe(false);
    expect(ROOM_TAGS_MAX).toBe(5);
  });

  it("travel with a new room and with saved settings, and stay optional", () => {
    const base = { name: "Friday Night", category: "Chill", isPrivate: false, source: "spotify" };
    expect(createLiveRoomSchema.parse({ ...base, tags: ["Jazz"] }).tags).toEqual(["jazz"]);
    expect(createLiveRoomSchema.parse(base).tags).toBeUndefined();
    const settings = { roomId: ID(1), name: "Friday Night", description: "", isPrivate: false, maxMembers: 10, invitePolicy: "managers", linksEnabled: true, modsCanRemove: true };
    expect(updateRoomSettingsSchema.parse({ ...settings, tags: ["Jazz"] }).tags).toEqual(["jazz"]);
    expect(updateRoomSettingsSchema.parse(settings).tags).toBeUndefined();
    expect(updateRoomSettingsSchema.safeParse({ ...settings, tags: null }).success).toBe(false);
    expect(updateRoomSettingsSchema.safeParse({ ...settings, tags: ["<x>"] }).success).toBe(false);
  });
});

describe("reporting a room", () => {
  it("accepts exactly the reasons the database knows, with short plain words", () => {
    for (const reason of REPORT_REASONS) {
      expect(isReportReason(reason.value)).toBe(true);
      expect(reportRoomSchema.safeParse({ roomId: ID(1), reason: reason.value }).success).toBe(true);
    }
    for (const bad of ["boring", "", "SPAM", null, 5]) {
      expect(isReportReason(bad)).toBe(false);
      expect(reportRoomSchema.safeParse({ roomId: ID(1), reason: bad }).success, String(bad)).toBe(false);
    }
    expect(reportRoomSchema.parse({ roomId: ID(1), reason: "spam", details: "   " }).details).toBeNull();
    expect(reportRoomSchema.parse({ roomId: ID(1), reason: "spam", details: "  hello  " }).details).toBe("hello");
    expect(reportRoomSchema.safeParse({ roomId: ID(1), reason: "spam", details: "x".repeat(501) }).success).toBe(false);
    expect(reportRoomSchema.safeParse({ roomId: ID(1), reason: "spam", details: "bad\u0007" }).success).toBe(false);
    expect(reportRoomSchema.safeParse({ roomId: "nope", reason: "spam" }).success).toBe(false);
    expect(reportRoomSchema.parse({ roomId: ID(1), reason: "spam", details: "two\nlines" }).details).toBe("two\nlines");
  });
});

describe("a room as discovery shows it", () => {
  const row = (over: Partial<DiscoverRow> = {}): DiscoverRow => ({
    id: ID(1),
    name: "Late Night Lo-Fi",
    description: "Slow beats",
    category: "Chill",
    music_source: "spotify",
    cover_path: null,
    host_id: ID(2),
    host_username: "mira_ellis",
    host_display_name: "Mira Ellis",
    host_avatar_path: null,
    member_count: "3",
    max_members: 50,
    has_space: true,
    is_member: false,
    created_at: "2026-12-15T10:00:00Z",
    total_count: "1",
    tags: ["lo-fi", "late night"],
    moderators: [{ id: ID(2), username: "mira_ellis", display_name: "Mira Ellis", avatar_path: null, role: "host" }, { id: ID(3), username: "jonas_park", display_name: "Jonas Park", avatar_path: null, role: "co_host" }],
    listening_now: "2",
    joined_24h: 4,
    friends_here: { count: 2, people: [{ id: ID(4), username: "leila_haddad", display_name: "Leila Haddad", avatar_path: null }] },
    ...over,
  });

  it("carries the community: tags, moderators, who is listening and which friends are in", () => {
    const room = toDiscoverRoom(row(), URL_);
    expect(room).toMatchObject({ name: "Late Night Lo-Fi", memberCount: 3, tags: ["lo-fi", "late night"], listeningNow: 2, joinedToday: 4 });
    expect(room.moderators.map((m) => [m.person.displayName, m.role])).toEqual([["Mira Ellis", "host"], ["Jonas Park", "co_host"]]);
    expect(room.friendsHere).toMatchObject({ count: 2 });
    expect(room.friendsHere.people[0]).toMatchObject({ displayName: "Leila Haddad", username: "leila_haddad" });
  });

  it("falls back to an empty community when an older server sends none, or sends nonsense", () => {
    const empty = { tags: [], moderators: [], listeningNow: 0, joinedToday: 0, friendsHere: { count: 0, people: [] } };
    const old = row();
    delete old.tags;
    delete old.moderators;
    delete old.listening_now;
    delete old.joined_24h;
    delete old.friends_here;
    expect(toDiscoverRoom(old, URL_)).toMatchObject(empty);
    expect(toDiscoverRoom(row({ tags: "jazz" as unknown as string[], moderators: "x", listening_now: -4, joined_24h: "many", friends_here: { count: -1, people: [] } }), URL_)).toMatchObject(empty);
  });

  it("drops badly formed tags and anything past five, and refuses odd moderators", () => {
    const community = toCommunity({ tags: ["ok", "Bad", "<x>", 5, "fine", "a", "b2", "c3", "d4", "e5"], moderators: [{ id: "nope", username: "x", display_name: "x", avatar_path: null, role: "host" }] }, URL_);
    expect(community.tags).toEqual(["ok", "fine", "b2", "c3", "d4"]);
    expect(community.moderators).toEqual([]);
    expect(toCommunity({ moderators: [{ id: ID(1), username: "a_b", display_name: "A", avatar_path: null, role: "member" }] }, URL_).moderators).toEqual([]);
  });
});

describe("kept in step with the database", () => {
  const sql = readFileSync("supabase/migrations/20261214290000_discovery.sql", "utf8");

  it("knows exactly the report reasons the database accepts", () => {
    const match = sql.match(/constraint room_reports_reason_valid\s+check \(reason in \(([^)]*)\)\)/);
    const reasons = [...(match?.[1] ?? "").matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
    expect(reasons.sort()).toEqual(REPORT_REASONS.map((r) => r.value).sort());
    const inFunction = sql.match(/p_reason not in \(([^)]*)\)/);
    expect([...(inFunction?.[1] ?? "").matchAll(/'([a-z]+)'/g)].map((m) => m[1]).sort()).toEqual(REPORT_REASONS.map((r) => r.value).sort());
  });

  it("knows the sorts and the tag limits the database uses", () => {
    expect([...DISCOVER_SORTS].sort()).toEqual(["active", "listening", "newest", "trending"]);
    for (const sort of DISCOVER_SORTS) {
      expect(DISCOVER_SORT_LABEL[sort]).toBeTruthy();
      if (sort !== "newest") expect(sql, sort).toContain(`p_sort = '${sort}'`);
    }
    expect(sql).toContain(`cardinality(p_tags) <= ${ROOM_TAGS_MAX}`);
    expect(sql).toContain("char_length(t) not between 2 and 24");
  });
});

describe("people the database suggests", () => {
  const person = (over: Record<string, unknown> = {}) => ({
    id: ID(10),
    username: "jonas_park",
    display_name: "Jonas Park",
    avatar_path: null,
    bio: "Plays keys.",
    relationship: "none",
    following: false,
    can_follow: true,
    score: 7,
    reasons: {
      mutual: { count: 2, people: [{ id: ID(11), username: "mira_ellis", display_name: "Mira Ellis", avatar_path: null }, { id: ID(12), username: "leila_h", display_name: "Leila Haddad", avatar_path: null }] },
      tags: ["jazz", "lo-fi"],
      rooms: ["Late Night Lo-Fi"],
      artists: 3,
      follows_you: true,
    },
    ...over,
  });

  it("is read into a page, with picture addresses built from stored paths", () => {
    const page = parsePeoplePage({ total: 1, items: [person({ avatar_path: `${ID(10)}/22222222-2222-4222-8222-222222222222.webp` })] }, URL_);
    expect(page?.total).toBe(1);
    expect(page?.items[0]).toMatchObject({ username: "jonas_park", relationship: "none", canFollow: true, score: 7, bio: "Plays keys." });
    expect(page?.items[0]!.avatarUrl).toBe(`${URL_}/storage/v1/object/public/avatars/${ID(10)}/22222222-2222-4222-8222-222222222222.webp`);
    expect(page?.items[0]!.reasons).toMatchObject({ tags: ["jazz", "lo-fi"], rooms: ["Late Night Lo-Fi"], artists: 3, followsYou: true });
  });

  it("drops people who do not fit, repeats, and usernames that could bend a link", () => {
    const bad = ["", "ab", "../x", "a/b", "Bob", "bob smith", "x".repeat(25), "%2e%2e"];
    const items = [person(), person(), { nonsense: true }, person({ id: ID(13), relationship: "stranger" }), ...bad.map((username, i) => person({ id: ID(20 + i), username }))];
    const page = parsePeoplePage({ total: 9, items }, URL_);
    expect(page?.items.map((p) => p.id)).toEqual([ID(10)]);
    expect(page?.total).toBe(9);
  });

  it("is not a page when it does not look like one", () => {
    for (const bad of [null, [], "x", {}, { total: "many", items: [] }, { total: 1 }, { total: -1, items: [] }]) expect(parsePeoplePage(bad, URL_), JSON.stringify(bad)).toBeNull();
  });

  it("turns blank bios into none", () => {
    expect(parsePeoplePage({ total: 1, items: [person({ bio: "   " })] }, URL_)?.items[0]!.bio).toBeNull();
    expect(parsePeoplePage({ total: 1, items: [person({ bio: null })] }, URL_)?.items[0]!.bio).toBeNull();
  });

  it("explains itself in plain sentences, strongest first, and only with real reasons", () => {
    const parsed = parsePeoplePage({ total: 1, items: [person()] }, URL_)!.items[0] as SuggestedPerson;
    expect(reasonLines(parsed).map((l) => l.text)).toEqual([
      "2 friends in common: Mira Ellis and Leila Haddad",
      "You both like jazz and lo-fi",
      "You are both in Late Night Lo-Fi",
      "3 favourite artists in common",
      "Follows you",
    ]);
    const none = parsePeoplePage({ total: 1, items: [person({ reasons: { mutual: { count: 0, people: [] }, tags: [], rooms: [], artists: 0, follows_you: false } })] }, URL_)!.items[0]!;
    expect(reasonLines(none)).toEqual([]);
    const many = parsePeoplePage({ total: 1, items: [person({ reasons: { mutual: { count: 5, people: [{ id: ID(11), username: "mira_ellis", display_name: "Mira", avatar_path: null }] }, tags: [], rooms: [], artists: 1, follows_you: false } })] }, URL_)!.items[0]!;
    expect(reasonLines(many).map((l) => l.text)).toEqual(["5 friends in common: Mira and 4 more", "1 favourite artist in common"]);
    const one = parsePeoplePage({ total: 1, items: [person({ reasons: { mutual: { count: 1, people: [{ id: ID(11), username: "mira_ellis", display_name: "Mira", avatar_path: null }] }, tags: [], rooms: [], artists: 0, follows_you: false } })] }, URL_)!.items[0]!;
    expect(reasonLines(one).map((l) => l.text)).toEqual(["1 friend in common: Mira"]);
  });

  it("writes lists of names in plain English", () => {
    expect(joinNames([])).toBe("");
    expect(joinNames(["a"])).toBe("a");
    expect(joinNames(["a", "b"])).toBe("a and b");
    expect(joinNames(["a", "b", "c"])).toBe("a, b and c");
  });

  it("offers a person's own genres as one-tap searches, each once", () => {
    expect(genreChoices(["Jazz", "jazz", " Lo-Fi ", "", "Rock"])).toEqual(["Jazz", "Lo-Fi", "Rock"]);
    expect(genreChoices(Array.from({ length: 12 }, (_, i) => `g${i}`), 5)).toHaveLength(5);
    expect(genreChoices([])).toEqual([]);
  });
});
