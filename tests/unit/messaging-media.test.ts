import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { describeChatError } from "@/lib/messaging/errors";
import { ALL_EMOJI, EMOJI_CATEGORIES, addRecentEmoji, insertAtCaret, searchEmoji } from "@/lib/messaging/emoji-data";
import { GIF_ID_PATTERN, cleanGifQuery, gifImageUrl, gifPageUrl, isGifId, parseGifRefs, parseGiphyPage } from "@/lib/messaging/gifs";
import { STICKERS, STICKER_IDS, stickerById } from "@/lib/messaging/stickers";
import { messageSummary } from "@/lib/messaging/thread-state";
import { parseMessage } from "@/lib/messaging/types";

import { message } from "./messaging-fakes";

const migration = readFileSync(join(process.cwd(), "supabase/migrations/20261214240000_stickers_gifs.sql"), "utf8");

describe("stickers", () => {
  it("are exactly the stickers the database accepts", () => {
    const fn = /create or replace function public\.chat_sticker_allowed[\s\S]*?\$\$;/.exec(migration)![0];
    const list = /in \(([^)]*)\)/.exec(fn)![1]!;
    const sql = [...list.matchAll(/'([^']+)'/g)].map((match) => match[1]);
    expect(sql).toEqual([...STICKER_IDS]);
  });

  it("have plain ids, one or two short lines, real colours and a picture", () => {
    const icons = new Set(["wave", "smile", "heart", "flame", "note", "bolt", "star", "check", "phones", "moon", "clock", "replay"]);
    expect(new Set(STICKER_IDS).size).toBe(STICKER_IDS.length);
    for (const sticker of STICKERS) {
      expect(sticker.id, sticker.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(sticker.id.length).toBeLessThanOrEqual(30);
      expect(sticker.lines.length).toBeGreaterThanOrEqual(1);
      expect(sticker.lines.length).toBeLessThanOrEqual(2);
      for (const line of sticker.lines) expect(line.length, line).toBeLessThanOrEqual(8);
      expect(sticker.from).toMatch(/^#[0-9a-f]{6}$/);
      expect(sticker.to).toMatch(/^#[0-9a-f]{6}$/);
      expect(icons.has(sticker.icon), sticker.icon).toBe(true);
      expect(Math.abs(sticker.tilt)).toBeLessThanOrEqual(8);
      expect(sticker.label.length).toBeGreaterThan(1);
    }
    expect(STICKER_IDS.length).toBeGreaterThanOrEqual(16);
  });

  it("are found by id, and an unknown id is not a sticker", () => {
    expect(stickerById("yo")?.label).toBe("Yo!");
    expect(stickerById("nope")).toBeNull();
    expect(stickerById(null)).toBeNull();
    expect(stickerById("")).toBeNull();
  });
});

describe("emoji", () => {
  it("are a real, tidy set: every emoji has a name, none is repeated in a group, none is a joined or invisible sequence", () => {
    expect(EMOJI_CATEGORIES.length).toBeGreaterThanOrEqual(6);
    for (const category of EMOJI_CATEGORIES) {
      expect(category.emoji.length, category.id).toBeGreaterThanOrEqual(20);
      expect(new Set(category.emoji.map((entry) => entry.emoji)).size, category.id).toBe(category.emoji.length);
    }
    for (const entry of ALL_EMOJI) {
      expect(entry.name.length, entry.emoji).toBeGreaterThan(1);
      expect(entry.emoji.length, entry.name).toBeLessThanOrEqual(4);
      expect(entry.emoji, entry.name).not.toMatch(/\u200D|[\u{1F3FB}-\u{1F3FF}]|[\u0000-\u001F]/u);
      expect(/\p{Extended_Pictographic}|\p{Emoji}/u.test(entry.emoji), entry.name).toBe(true);
    }
    expect(ALL_EMOJI.length).toBeGreaterThan(250);
    expect(new Set(ALL_EMOJI.map((entry) => entry.emoji)).size).toBe(ALL_EMOJI.length);
  });

  it("include the reactions people already use, so the two sets feel the same", () => {
    for (const emoji of ["👍", "❤️", "😂", "🎉", "😮", "😢", "🔥", "👀"]) expect(ALL_EMOJI.some((entry) => entry.emoji === emoji), emoji).toBe(true);
  });

  it("can be searched by any word in their name, best matches first", () => {
    expect(searchEmoji("heart eyes")[0]?.emoji).toBe("😍");
    expect(searchEmoji("FIRE").some((entry) => entry.emoji === "🔥")).toBe(true);
    expect(searchEmoji("pizza")[0]?.emoji).toBe("🍕");
    expect(searchEmoji("  ")).toEqual([]);
    expect(searchEmoji("zzzzzz")).toEqual([]);
    expect(searchEmoji("a", 5).length).toBeLessThanOrEqual(5);
    // a word at the start of a name ranks above one in the middle of it
    const names = searchEmoji("sad").map((entry) => entry.name.split(" "));
    const firstMiddleOnly = names.findIndex((words) => !words.some((word) => word.startsWith("sad")));
    const lastStarting = names.map((words) => words.some((word) => word.startsWith("sad"))).lastIndexOf(true);
    if (firstMiddleOnly >= 0) expect(lastStarting).toBeLessThan(firstMiddleOnly);
  });

  it("keep a recently-used row: newest first, no repeats, a limit", () => {
    expect(addRecentEmoji([], "😀")).toEqual(["😀"]);
    expect(addRecentEmoji(["😀", "🔥"], "🔥")).toEqual(["🔥", "😀"]);
    expect(addRecentEmoji(["a", "b", "c"], "d", 3)).toEqual(["d", "a", "b"]);
  });

  it("go into the text where the caret is, or over a selection", () => {
    expect(insertAtCaret("hello world", 5, 5, "😀")).toEqual({ text: "hello😀 world", caret: 7 });
    expect(insertAtCaret("hello world", 6, 11, "🌍")).toEqual({ text: "hello 🌍", caret: 8 });
    expect(insertAtCaret("", 0, 0, "🎉")).toEqual({ text: "🎉", caret: 2 });
    expect(insertAtCaret("abc", 99, 120, "!")).toEqual({ text: "abc!", caret: 4 });
    expect(insertAtCaret("abc", -4, -2, "!")).toEqual({ text: "!abc", caret: 1 });
    expect(insertAtCaret("abc", 2, 1, "!")).toEqual({ text: "ab!c", caret: 3 }); // a backwards selection is treated as a caret
  });
});

describe("GIFs", () => {
  it("accept only a plain GIPHY id", () => {
    for (const good of ["3o7TKSjRrfIPjeiVyM", "abcde", "A1b2C3d4E5"]) expect(isGifId(good), good).toBe(true);
    for (const bad of ["", "abcd", "x".repeat(41), "has space", "a/b/c/d/e", "../../x", "https://evil.example/x.gif", "dots.in.id", "id;drop", 12345678, null, undefined, {}, ["abcde"]]) {
      expect(isGifId(bad), String(bad)).toBe(false);
    }
    expect(GIF_ID_PATTERN.test("3o7TKSjRrfIPjeiVyM")).toBe(true);
  });

  it("build their addresses only from a valid id, on GIPHY's own host", () => {
    expect(gifImageUrl("3o7TKSjRrfIPjeiVyM")).toBe("https://media.giphy.com/media/3o7TKSjRrfIPjeiVyM/200w.gif");
    expect(gifPageUrl("3o7TKSjRrfIPjeiVyM")).toBe("https://giphy.com/gifs/3o7TKSjRrfIPjeiVyM");
    for (const bad of ["../x", "a/b/c/d/e", "https://evil.example/x", "abcd", ""]) {
      expect(() => gifImageUrl(bad), bad).toThrow();
      expect(() => gifPageUrl(bad), bad).toThrow();
    }
    expect(new URL(gifImageUrl("abcde12345")).hostname).toBe("media.giphy.com");
  });

  it("tidy a search: one line, no control characters, at most 50 characters", () => {
    expect(cleanGifQuery("  funny   cat \n\t dance ")).toBe("funny cat dance");
    expect(cleanGifQuery("a\u0001b\u202Ec")).toBe("a b c");
    expect(cleanGifQuery("x".repeat(80))).toHaveLength(50);
    expect(cleanGifQuery(null)).toBe("");
    expect(cleanGifQuery(undefined)).toBe("");
  });

  it("keep only an id, a size and a short title from GIPHY's answer, and say whether there is more", () => {
    const entry = (id: string, extra: Record<string, unknown> = {}) => ({
      id,
      title: "A funny cat dancing GIF",
      images: { fixed_width: { width: "200", height: "150", url: "https://media2.giphy.com/very/long?cid=secret" }, original: { url: "https://x" } },
      url: "https://giphy.com/gifs/x",
      user: { username: "someone" },
      ...extra,
    });
    const page = parseGiphyPage({ data: [entry("aaaaa11111"), entry("bbbbb22222", { title: "" }), entry("aaaaa11111")], pagination: { total_count: 100, count: 3, offset: 0 } }, 0);
    expect(page.items).toEqual([
      { id: "aaaaa11111", width: 200, height: 150, title: "A funny cat dancing GIF" },
      { id: "bbbbb22222", width: 200, height: 150, title: null },
    ]);
    expect(Object.keys(page.items[0]!).sort()).toEqual(["height", "id", "title", "width"]);
    expect(page.next).toBe(3);
    expect(parseGiphyPage({ data: [entry("aaaaa11111")], pagination: { total_count: 1, count: 1 } }, 0).next).toBeNull();
    expect(parseGiphyPage({ data: [entry("aaaaa11111")], pagination: { total_count: 50, count: 1 } }, 24).next).toBe(25);
  });

  it("drop anything from GIPHY's answer that is not exactly what is expected", () => {
    const wrongId = [{ id: "../../etc", images: { fixed_width: { width: "10", height: "10" } } }, { id: 5, images: { fixed_width: { width: "10", height: "10" } } }, { id: "bad id!", images: { fixed_width: { width: "10", height: "10" } } }];
    const wrongSize = [
      { id: "aaaaa11111", images: { fixed_width: { width: "0", height: "10" } } },
      { id: "bbbbb22222", images: { fixed_width: { width: "99999", height: "10" } } },
      { id: "ccccc33333", images: { fixed_width: { width: "x", height: "10" } } },
      { id: "ddddd44444", images: {} },
      { id: "eeeee55555" },
    ];
    expect(parseGiphyPage({ data: [...wrongId, ...wrongSize, null, "text", 5] }, 0).items).toEqual([]);
    for (const nothing of [null, undefined, "x", 5, [], {}, { data: "no" }, { data: {} }]) expect(parseGiphyPage(nothing, 0)).toEqual({ items: [], next: null });
    expect(parseGiphyPage({ data: [{ id: "aaaaa11111", title: "x".repeat(400), images: { fixed_width: { width: 10, height: 10 } } }] }, 0).items[0]!.title!.length).toBeLessThanOrEqual(100);
  });

  it("are re-checked in the browser as well, so a bad answer never reaches the screen", () => {
    expect(parseGifRefs([{ id: "aaaaa11111", width: 200, height: 100, title: "Hi" }, { id: "../x", width: 1, height: 1 }, { id: "bbbbb22222", width: 0, height: 5 }, null, "x"])).toEqual([{ id: "aaaaa11111", width: 200, height: 100, title: "Hi" }]);
    expect(parseGifRefs("no")).toEqual([]);
    expect(parseGifRefs([{ id: "ccccc33333", width: 10, height: 10, title: 5 }])[0]!.title).toBeNull();
  });
});

describe("messages that are a sticker or a GIF", () => {
  it("are read from the database's answer, and older messages count as text", () => {
    const sticker = parseMessage({ ...message(1), kind: "sticker", sticker: "yo", body: "" });
    expect(sticker).toMatchObject({ kind: "sticker", sticker: "yo", gif: null });
    const gif = parseMessage({ ...message(2), kind: "gif", gif: { id: "aaaaa11111", width: 200, height: 100, title: null }, body: "" });
    expect(gif).toMatchObject({ kind: "gif", gif: { id: "aaaaa11111", width: 200, height: 100, title: null } });
    const { kind: _kind, sticker: _sticker, gif: _gif, ...oldShape } = message(3);
    expect([_kind, _sticker, _gif].length).toBe(3);
    expect(parseMessage(oldShape)).toMatchObject({ kind: "text", sticker: null, gif: null });
  });

  it("drop a GIF whose id is not a plain id", () => {
    expect(parseMessage({ ...message(1), kind: "gif", gif: { id: "https://evil.example/x.gif", width: 200, height: 100, title: null }, body: "" })).toBeNull();
    expect(parseMessage({ ...message(1), kind: "movie" })).toBeNull();
  });

  it("are named in short lines by what they are", () => {
    expect(messageSummary({ body: "hello", kind: "text", attachments: [] })).toBe("hello");
    expect(messageSummary({ body: "", kind: "sticker", attachments: [] })).toBe("Sticker");
    expect(messageSummary({ body: "", kind: "gif", attachments: [] })).toBe("GIF");
    expect(messageSummary({ body: "", kind: "text", attachments: [{ id: "a", fileName: "a.png", mimeType: "image/png", sizeBytes: 1 }] })).toBe("Attachment");
    expect(messageSummary({ body: "", kind: "text", attachments: [] })).toBe("");
  });

  it("have plain-words errors", () => {
    expect(describeChatError({ message: "invalid_media", code: "22023" })).toMatchObject({ kind: "invalid_media", retryable: false, message: expect.stringMatching(/can't be sent/) });
    expect(describeChatError({ message: "not_editable", code: "22023" })).toMatchObject({ kind: "not_editable", message: expect.stringMatching(/can't be edited/) });
  });
});
