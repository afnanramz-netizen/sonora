import { describe, expect, it } from "vitest";

import { COVER_BUCKET, coverObjectPath, coverPublicUrl, detectCoverImageType, isRoomCoverPath } from "@/lib/rooms/cover";
import { discoverSearch, parseDiscoverParams } from "@/lib/rooms/discover-params";
import { roomFailure } from "@/lib/rooms/failures";
import { hashInviteToken, makeInviteToken } from "@/lib/rooms/invite-secret";
import { joinPath, parseInvite } from "@/lib/rooms/invite-token";

const ROOM = "6464e08b-9c0b-4e39-b7d2-8e0836601485";

describe("invitation tokens", () => {
  it("makes 43-character URL-safe tokens that never repeat", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i += 1) {
      const token = makeInviteToken();
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      seen.add(token);
    }
    expect(seen.size).toBe(200);
  });

  it("hashes to a stable 64-character hex value that does not contain the token", () => {
    const token = makeInviteToken();
    const hash = hashInviteToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashInviteToken(token)).toBe(hash);
    expect(hashInviteToken(`${token}x`)).not.toBe(hash);
    expect(hash).not.toContain(token.slice(0, 8));
    // Known answer, so a change of algorithm is noticed.
    expect(hashInviteToken("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("reads a pasted token, a link, or an old code", () => {
    const token = makeInviteToken();
    expect(parseInvite(token)).toEqual({ kind: "link", token });
    expect(parseInvite(`  ${token}\n`)).toEqual({ kind: "link", token });
    expect(parseInvite(`https://sonora.example${joinPath(token)}`)).toEqual({ kind: "link", token });
    expect(parseInvite(`sonora.example/rooms/join/${token}/`)).toEqual({ kind: "link", token });
    const code = "0123456789abcdef0123456789abcdef";
    expect(parseInvite(code)).toEqual({ kind: "legacy", code });
    expect(parseInvite(code.toUpperCase())).toEqual({ kind: "legacy", code });
    expect(parseInvite(`https://sonora.example/rooms/join/${code}`)).toEqual({ kind: "legacy", code });
  });

  it("keeps a token's capital letters (they matter)", () => {
    const token = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE";
    expect(token).toHaveLength(43);
    expect(parseInvite(token)).toEqual({ kind: "link", token });
  });

  it("refuses anything else", () => {
    for (const text of ["", "   ", "hello", "a".repeat(42), "a".repeat(44), `${"a".repeat(42)}!`, "https://evil.example/", "https://x.example/rooms/join/short", `https://x.example/other/${"a".repeat(43)}`, "x".repeat(400), "http://[::1"]) {
      expect(parseInvite(text), text).toBeNull();
    }
  });
});

describe("room cover pictures", () => {
  it("builds and recognises a path inside the room's own folder only", () => {
    const path = coverObjectPath(ROOM, "11111111-2222-3333-4444-555555555555", "webp");
    expect(path).toBe(`${ROOM}/11111111-2222-3333-4444-555555555555.webp`);
    expect(isRoomCoverPath(ROOM, path)).toBe(true);
    expect(isRoomCoverPath("11111111-2222-3333-4444-555555555555", path)).toBe(false);
    expect(isRoomCoverPath(ROOM, `${ROOM}/../x.png`)).toBe(false);
    expect(isRoomCoverPath(ROOM, `${ROOM}/11111111-2222-3333-4444-555555555555.gif`)).toBe(false);
  });

  it("makes a public address and handles no cover", () => {
    expect(coverPublicUrl("https://x.supabase.co/", null)).toBeNull();
    expect(coverPublicUrl("https://x.supabase.co/", "a/b.png")).toBe(`https://x.supabase.co/storage/v1/object/public/${COVER_BUCKET}/a/b.png`);
  });

  it("tells pictures from other files by their first bytes, not their names", () => {
    expect(detectCoverImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))?.ext).toBe("jpg");
    expect(detectCoverImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))?.ext).toBe("png");
    expect(detectCoverImageType(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(detectCoverImageType(new TextEncoder().encode("GIF89a......"))).toBeNull();
  });
});

describe("discovery search words", () => {
  const read = (query: string) => parseDiscoverParams(new URLSearchParams(query));

  it("falls back to plain defaults", () => {
    expect(read("")).toEqual({ query: null, source: null, category: null, tag: null, sort: "newest", page: 1 });
    expect(read("q=%20%20&source=tidal&sort=popular&page=abc&category=Metal&tag=%3Cb%3E")).toEqual({ query: null, source: null, category: null, tag: null, sort: "newest", page: 1 });
  });

  it("keeps good values and trims, limits and cleans the rest", () => {
    expect(read("q=%20chill%20beats%20&source=youtube&sort=active&page=3")).toEqual({ query: "chill beats", source: "youtube", category: null, tag: null, sort: "active", page: 3 });
    expect(read("category=Chill&tag=%20Late%20%20NIGHT%20&sort=trending")).toMatchObject({ category: "Chill", tag: "late night", sort: "trending" });
    expect(read("sort=listening").sort).toBe("listening");
    expect(read(`q=${"a".repeat(200)}`).query).toHaveLength(60);
    expect(read("q=a%00b%0Ac").query).toBe("a b c");
  });

  it("keeps the page a whole number from 1 to 500", () => {
    expect(read("page=0").page).toBe(1);
    expect(read("page=-4").page).toBe(1);
    expect(read("page=2.5").page).toBe(1);
    expect(read("page=99999").page).toBe(500);
  });

  it("writes only what differs from the default into an address", () => {
    expect(discoverSearch({ query: null, source: null, category: null, tag: null, sort: "newest", page: 1 })).toBe("");
    expect(discoverSearch({ query: "a b", source: "spotify", sort: "active", page: 2 })).toBe("?q=a+b&source=spotify&sort=active&page=2");
    expect(discoverSearch({ category: "Focus", tag: "lo-fi", sort: "trending" })).toBe("?category=Focus&tag=lo-fi&sort=trending");
    expect(discoverSearch({ tag: "late night" })).toBe("?tag=late+night");
  });
});

describe("database refusals in plain words", () => {
  const code = (message: string, errcode?: string) => roomFailure({ message, code: errcode }, "fallback");

  it("turns each known code into a sentence and a failure kind, never the raw code", () => {
    const cases: [string, string][] = [
      ["room_closed", "conflict"],
      ["room_full", "conflict"],
      ["not_allowed", "forbidden"],
      ["room_not_found", "not_found"],
      ["not_friends", "forbidden"],
      ["already_invited", "conflict"],
      ["link_expired", "conflict"],
      ["link_used_up", "conflict"],
      ["link_revoked", "conflict"],
      ["link_not_found", "not_found"],
      ["too_many_links", "conflict"],
      ["user_not_found", "not_found"],
      ["already_requested", "conflict"],
      ["capacity_below_members", "conflict"],
    ];
    for (const [text, kind] of cases) {
      const failure = code(`error: ${text}`);
      expect(failure.error.code, text).toBe(kind);
      expect(failure.error.message, text).not.toContain("_");
    }
  });

  it("falls back to a short permission message or the caller's own sentence", () => {
    expect(code("anything", "42501").error.code).toBe("forbidden");
    expect(code("anything", "23514").error.code).toBe("validation_failed");
    expect(code("boom").error).toMatchObject({ code: "internal", message: "fallback" });
    expect(code("not_signed_in", "28000").error.code).toBe("unauthenticated");
  });
});
