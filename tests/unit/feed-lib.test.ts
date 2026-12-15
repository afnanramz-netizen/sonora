/**
 * The feed's reading and wording code: what the database answers is checked before
 * any screen sees it (a bad item is dropped, never half drawn), the sentences name
 * the right person and place, reactions are guessed correctly before the server
 * answers, and lists merge without repeats. Also keeps the app's lists in step with
 * the database migration (a test reads the SQL and compares).
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { parseFeedItem, parseFeedPage, parseListeningNow, parseReactionState } from "@/lib/feed/parse";
import { EMPTY_TEXT, FILTER_LABEL, appendPage, filterFromLabel, guessReaction, hasNewer, reactionName, reactionTotal, sentenceOf, sentenceText, withReactions } from "@/lib/feed/present";
import { FEED_FILTERS, FEED_KINDS, QUICK_REACTIONS, type FeedItem } from "@/lib/feed/types";
import { REACTION_EMOJI } from "@/lib/messaging/reactions";

const URL_ = "https://p.supabase.co";
const ME = "aaaaaaaa-0000-4000-8000-000000000001";
const BOB = "bbbbbbbb-0000-4000-8000-000000000002";
const CAROL = "cccccccc-0000-4000-8000-000000000003";
const ROOM = "dddddddd-0000-4000-8000-000000000004";
const EVENT = "eeeeeeee-0000-4000-8000-000000000005";

const person = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ id, username: name.toLowerCase(), display_name: name, avatar_path: null, ...extra });
const room = { id: ROOM, name: "Late Night Lo-Fi", category: "Chill", music_source: "spotify", member_count: 3 };
const raw = (over: Record<string, unknown> = {}) => ({
  id: EVENT,
  kind: "room_opened",
  created_at: "2026-12-14T10:00:00Z",
  relationship: "friend",
  actor: person(BOB, "Bob"),
  room,
  target: null,
  achievement: null,
  reactions: {},
  mine: [],
  ...over,
});
const item = (over: Partial<FeedItem> = {}): FeedItem => ({ ...parseFeedItem(raw(), URL_)!, ...over });

describe("reading one item", () => {
  it("accepts a good item and builds the picture address from the stored path", () => {
    const parsed = parseFeedItem(raw({ actor: person(BOB, "Bob", { avatar_path: `${BOB}/11111111-1111-4111-8111-111111111111.webp` }) }), URL_);
    expect(parsed).toMatchObject({ id: EVENT, kind: "room_opened", relationship: "friend", room: { id: ROOM, name: "Late Night Lo-Fi", musicSource: "spotify", memberCount: 3 } });
    expect(parsed?.actor.avatarUrl).toBe(`${URL_}/storage/v1/object/public/avatars/${BOB}/11111111-1111-4111-8111-111111111111.webp`);
    expect(parseFeedItem(raw(), URL_)?.actor.avatarUrl).toBeNull();
  });

  it("drops anything that is not shaped right, and anything its kind cannot be shown without", () => {
    for (const bad of [null, "x", 5, [], {}, raw({ id: "nope" }), raw({ kind: "shared" }), raw({ relationship: "stranger" }), raw({ actor: null }), raw({ actor: { id: BOB } }), raw({ created_at: "" }), raw({ reactions: { "❤️": "many" } }), raw({ mine: "❤️" })]) {
      expect(parseFeedItem(bad, URL_), JSON.stringify(bad)).toBeNull();
    }
    expect(parseFeedItem(raw({ room: null }), URL_)).toBeNull(); // a room item needs its room
    expect(parseFeedItem(raw({ kind: "room_joined", room: null }), URL_)).toBeNull();
    expect(parseFeedItem(raw({ kind: "room_listened", room: null }), URL_)).toBeNull();
    expect(parseFeedItem(raw({ kind: "achievement", room: null, achievement: null }), URL_)).toBeNull();
    expect(parseFeedItem(raw({ kind: "followed", room: null, target: null }), URL_)).toBeNull();
    expect(parseFeedItem(raw({ room: { ...room, music_source: "napster" } }), URL_)).toBeNull();
  });

  it("drops an item whose username could bend a link", () => {
    for (const name of ["", "ab", "a/b", "..", "../admin", "bob?x=1", "Bob", "bob smith", "x".repeat(25), "bob%2F", "<b>bob</b>"]) {
      expect(parseFeedItem(raw({ actor: person(BOB, "Bob", { username: name }) }), URL_), name).toBeNull();
      expect(parseFeedItem(raw({ kind: "followed", room: null, target: person(CAROL, "Carol", { username: name }) }), URL_), `target ${name}`).toBeNull();
    }
    expect(parseListeningNow([{ user: person(BOB, "Bob", { username: "../x" }), relationship: "friend", room, since: "2026-12-14T10:00:00Z" }], URL_)).toEqual([]);
  });

  it("accepts an achievement and a follow with their details", () => {
    const achievement = parseFeedItem(raw({ kind: "achievement", room: null, achievement: { code: "first_listen", name: "First Listen", category: "listening", rarity: "common" } }), URL_);
    expect(achievement?.achievement).toEqual({ code: "first_listen", name: "First Listen", category: "listening", rarity: "common" });
    expect(parseFeedItem(raw({ kind: "achievement", room: null, achievement: { code: "first_listen", name: "First Listen", category: "listening", rarity: "mythic" } }), URL_)).toBeNull();
    const follow = parseFeedItem(raw({ kind: "followed", room: null, target: person(CAROL, "Carol") }), URL_);
    expect(follow?.target).toMatchObject({ id: CAROL, displayName: "Carol", username: "carol" });
  });

  it("keeps only the eight chat reactions, with real counts", () => {
    const parsed = parseFeedItem(raw({ reactions: { "❤️": 2, "🔥": 0, "💩": 4, "x": 1, "👍": 1 }, mine: ["❤️", "💩", "❤️", "👍"] }), URL_);
    expect(parsed?.reactions).toEqual({ "❤️": 2, "👍": 1 });
    expect(parsed?.mine).toEqual(["❤️", "👍"]);
    expect(parseFeedItem(raw({ reactions: { "❤️": -1 } }), URL_)).toBeNull();
  });
});

describe("reading a page", () => {
  it("returns the good items in order, drops bad and repeated ones, and keeps the cursor", () => {
    const page = parseFeedPage({ items: [raw(), { nonsense: true }, raw(), raw({ id: "ffffffff-0000-4000-8000-000000000006" })], next: { score: 1800000000, id: EVENT } }, URL_);
    expect(page?.items.map((entry) => entry.id)).toEqual([EVENT, "ffffffff-0000-4000-8000-000000000006"]);
    expect(page?.next).toEqual({ score: 1800000000, id: EVENT });
    expect(parseFeedPage({ items: [], next: null }, URL_)).toEqual({ items: [], next: null });
  });

  it("is not a page when it does not look like one", () => {
    for (const bad of [null, [], "x", {}, { items: "no", next: null }, { items: [], next: { score: "1", id: EVENT } }, { items: [], next: { score: 1.5, id: EVENT } }, { items: [], next: { score: 1, id: "nope" } }, { items: [] }]) {
      expect(parseFeedPage(bad, URL_), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe("reading who is listening now", () => {
  const entry = { user: person(BOB, "Bob"), relationship: "friend", room, since: "2026-12-14T10:00:00Z" };

  it("returns the listeners, once each", () => {
    const list = parseListeningNow([entry, entry, { ...entry, user: person(CAROL, "Carol"), relationship: "following" }], URL_);
    expect(list?.map((row) => [row.user.id, row.relationship, row.room.name])).toEqual([[BOB, "friend", "Late Night Lo-Fi"], [CAROL, "following", "Late Night Lo-Fi"]]);
  });

  it("drops entries that do not fit, shows nothing for what is not a list, and never carries a song", () => {
    expect(parseListeningNow([{ nope: 1 }, { ...entry, relationship: "self" }, { ...entry, room: null }], URL_)).toEqual([]);
    for (const bad of [null, {}, "x", 5]) expect(parseListeningNow(bad, URL_)).toBeNull();
    expect(Object.keys(parseListeningNow([{ ...entry, track: "secret-song" }], URL_)![0]!).sort()).toEqual(["relationship", "room", "since", "user"]);
  });
});

describe("reading a reaction answer", () => {
  it("accepts the answer and cleans it", () => {
    expect(parseReactionState({ id: EVENT, reactions: { "❤️": 2, "💩": 1 }, mine: ["❤️", "💩"] })).toEqual({ id: EVENT, reactions: { "❤️": 2 }, mine: ["❤️"] });
    for (const bad of [null, {}, { id: "x", reactions: {}, mine: [] }, { id: EVENT, reactions: [], mine: [] }, { id: EVENT, reactions: {} }]) expect(parseReactionState(bad), JSON.stringify(bad)).toBeNull();
  });
});

describe("the sentence of an item", () => {
  it("names the person, or says You, and links to the right places", () => {
    expect(sentenceOf(item(), ME)).toEqual({ who: "Bob", verb: "opened the room", what: { label: "Late Night Lo-Fi", href: `/rooms/${ROOM}` } });
    expect(sentenceOf(item({ actor: { id: ME, username: "me", displayName: "Afnan", avatarUrl: null } }), ME).who).toBe("You");
    expect(sentenceOf(item({ kind: "room_joined" }), ME).verb).toBe("joined");
    expect(sentenceOf(item({ kind: "room_listened" }), ME).verb).toBe("listened in");
  });

  it("says what was unlocked, and who was followed (you, or someone with a profile link)", () => {
    const unlocked = item({ kind: "achievement", room: null, achievement: { code: "room_creator", name: "Room Creator", category: "rooms", rarity: "common" } });
    expect(sentenceText(unlocked, ME)).toBe("Bob unlocked Room Creator");
    const toMe = item({ kind: "followed", room: null, target: { id: ME, username: "me", displayName: "Afnan", avatarUrl: null } });
    expect(sentenceOf(toMe, ME)).toEqual({ who: "Bob", verb: "started following", what: { label: "you", href: null } });
    const toCarol = item({ kind: "followed", room: null, target: { id: CAROL, username: "carol", displayName: "Carol", avatarUrl: null } });
    expect(sentenceOf(toCarol, ME).what).toEqual({ label: "Carol", href: "/u/carol" });
  });

  it("never turns a name into markup: it is returned as plain text", () => {
    const sneaky = item({ actor: { id: BOB, username: "bob", displayName: "<img src=x onerror=alert(1)>", avatarUrl: null } });
    expect(sentenceText(sneaky, ME)).toContain("<img src=x onerror=alert(1)>");
    expect(typeof sentenceOf(sneaky, ME).who).toBe("string");
  });
});

describe("reactions on an item", () => {
  it("shows your press at once: adds yours, or takes it back", () => {
    const base = item({ reactions: { "❤️": 2 }, mine: ["❤️"] });
    expect(guessReaction(base, "🔥")).toMatchObject({ reactions: { "❤️": 2, "🔥": 1 }, mine: ["❤️", "🔥"] });
    expect(guessReaction(base, "❤️")).toMatchObject({ reactions: { "❤️": 1 }, mine: [] });
    expect(guessReaction(guessReaction(base, "❤️"), "❤️")).toMatchObject({ reactions: { "❤️": 2 }, mine: ["❤️"] });
    const emptied = guessReaction(item({ reactions: { "🎉": 1 }, mine: ["🎉"] }), "🎉");
    expect(emptied.reactions).toEqual({}); // no "0" left behind
    expect(emptied.mine).toEqual([]);
    expect(base.reactions).toEqual({ "❤️": 2 }); // the original is untouched
  });

  it("totals the counts and replaces them with the server's answer", () => {
    expect(reactionTotal(item({ reactions: { "❤️": 2, "🔥": 3 } }))).toBe(5);
    expect(reactionTotal(item())).toBe(0);
    expect(withReactions(item(), { "👍": 4 }, ["👍"])).toMatchObject({ reactions: { "👍": 4 }, mine: ["👍"] });
  });

  it("gives every reaction a spoken name", () => {
    for (const emoji of REACTION_EMOJI) expect(reactionName(emoji), emoji).not.toBe("reaction");
    expect(reactionName("💩")).toBe("reaction");
  });
});

describe("lists", () => {
  const a = item({ id: "00000000-0000-4000-8000-00000000000a" });
  const b = item({ id: "00000000-0000-4000-8000-00000000000b" });
  const c = item({ id: "00000000-0000-4000-8000-00000000000c" });

  it("adds a later page without repeating anything already shown", () => {
    expect(appendPage([a, b], { items: [b, c], next: null }).map((x) => x.id)).toEqual([a.id, b.id, c.id]);
    expect(appendPage([], { items: [a], next: null })).toEqual([a]);
  });

  it("notices something new on the first page, and only then", () => {
    expect(hasNewer([a, b], [a, b])).toBe(false);
    expect(hasNewer([a, b], [c, a])).toBe(true);
    expect(hasNewer([a, b, c], [b])).toBe(false);
    expect(hasNewer([], [])).toBe(false);
  });
});

describe("filters and wording", () => {
  it("has a label for every view, round-trips them, and an honest empty message for each", () => {
    for (const filter of FEED_FILTERS) {
      expect(FILTER_LABEL[filter]).toBeTruthy();
      expect(filterFromLabel(FILTER_LABEL[filter])).toBe(filter);
      expect(EMPTY_TEXT[filter].title).toBeTruthy();
      expect(EMPTY_TEXT[filter].description).toBeTruthy();
    }
    expect(filterFromLabel("Everything")).toBeNull();
    expect(new Set(FEED_FILTERS.map((f) => EMPTY_TEXT[f].title)).size).toBe(FEED_FILTERS.length); // each view says its own thing
    expect(EMPTY_TEXT.friends.title).toBe("No friend activity yet");
    expect(EMPTY_TEXT.rooms.title).toBe("No room activity yet");
    expect(EMPTY_TEXT.achievements.title).toBe("No achievements yet");
    expect(new Set(FEED_FILTERS.map((f) => FILTER_LABEL[f])).size).toBe(FEED_FILTERS.length);
  });
});

describe("kept in step with the database", () => {
  const sql = readFileSync("supabase/migrations/20261214280000_social_feed.sql", "utf8");

  it("knows exactly the kinds the database allows", () => {
    const match = sql.match(/constraint activity_events_kind_valid\s+check \(kind in \(([^)]*)\)\)/);
    const kinds = [...(match?.[1] ?? "").matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(kinds.sort()).toEqual([...FEED_KINDS].sort());
  });

  it("knows exactly the views get_feed accepts", () => {
    const match = sql.match(/p_filter not in \(([^)]*)\)/);
    const filters = [...(match?.[1] ?? "").matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
    expect(filters.sort()).toEqual([...FEED_FILTERS].sort());
  });

  it("offers only reactions the database accepts", () => {
    for (const emoji of QUICK_REACTIONS) expect(REACTION_EMOJI as readonly string[]).toContain(emoji);
    expect(new Set(QUICK_REACTIONS).size).toBe(QUICK_REACTIONS.length);
  });
});
