import { describe, expect, it } from "vitest";

import { AVATAR_MAX_BYTES, avatarObjectPath, detectAvatarImageType, isOwnAvatarPath } from "@/lib/profiles/image";
import {
  avatarPublicUrl,
  fallbackDisplayName,
  fallbackUsername,
  formatMemberSince,
  hueFromId,
  toProfile,
  type ProfileRow,
} from "@/lib/profiles/profile";

const USER = "11111111-2222-4333-8444-555555555555";
const FILE = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

describe("detectAvatarImageType (magic bytes)", () => {
  it("recognises JPEG, PNG and WebP by content", () => {
    expect(detectAvatarImageType(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toEqual({ mime: "image/jpeg", ext: "jpg" });
    expect(detectAvatarImageType(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toEqual({ mime: "image/png", ext: "png" });
    const webp = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ");
    expect(detectAvatarImageType(webp)).toEqual({ mime: "image/webp", ext: "webp" });
  });

  it("refuses SVG, HTML, GIF and scripts, whatever the file is called", () => {
    const enc = (text: string) => new TextEncoder().encode(text);
    expect(detectAvatarImageType(enc('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).toBeNull();
    expect(detectAvatarImageType(enc("<!doctype html><script>alert(1)</script>"))).toBeNull();
    expect(detectAvatarImageType(enc("GIF89a....."))).toBeNull();
    expect(detectAvatarImageType(enc("#!/bin/sh\nrm -rf /"))).toBeNull();
  });

  it("refuses empty and truncated input", () => {
    expect(detectAvatarImageType(new Uint8Array())).toBeNull();
    expect(detectAvatarImageType(Uint8Array.from([0xff, 0xd8]))).toBeNull();
    expect(detectAvatarImageType(Uint8Array.from([0x89, 0x50]))).toBeNull();
  });

  it("matches the storage limit of 2 MB", () => {
    expect(AVATAR_MAX_BYTES).toBe(2 * 1024 * 1024);
  });
});

describe("avatar storage paths", () => {
  it("builds <user>/<random>.<ext>", () => {
    expect(avatarObjectPath(USER, FILE, "webp")).toBe(`${USER}/${FILE}.webp`);
  });

  it("accepts only paths inside the user's own folder", () => {
    expect(isOwnAvatarPath(USER, `${USER}/${FILE}.png`)).toBe(true);
    expect(isOwnAvatarPath(USER, `99999999-2222-4333-8444-555555555555/${FILE}.png`)).toBe(false);
    expect(isOwnAvatarPath(USER, `${USER}/../${FILE}.png`)).toBe(false);
    expect(isOwnAvatarPath(USER, `${USER}/${FILE}.svg`)).toBe(false);
    expect(isOwnAvatarPath(USER, `${USER}/nested/${FILE}.png`)).toBe(false);
  });
});

describe("profile mapping", () => {
  const row: ProfileRow = {
    id: USER,
    username: "alex_r",
    display_name: "Alex Rivera",
    avatar_path: `${USER}/${FILE}.webp`,
    bio: null,
    favorite_genres: ["Jazz"],
    listening_interests: null,
    created_at: "2026-12-12T10:00:00Z",
  };

  it("maps database columns to the app's shape", () => {
    const profile = toProfile(row, "https://abc.supabase.co/");
    expect(profile).toMatchObject({
      id: USER,
      username: "alex_r",
      displayName: "Alex Rivera",
      bio: "",
      favoriteGenres: ["Jazz"],
      listeningInterests: [],
    });
    expect(profile.avatarUrl).toBe(`https://abc.supabase.co/storage/v1/object/public/avatars/${USER}/${FILE}.webp`);
  });

  it("has no picture address when no picture is set", () => {
    expect(avatarPublicUrl("https://abc.supabase.co", null)).toBeNull();
    expect(toProfile({ ...row, avatar_path: null }, "https://abc.supabase.co").avatarUrl).toBeNull();
  });

  it("mirrors the database fallbacks", () => {
    expect(fallbackUsername(USER)).toBe("user_111111112222");
    expect(fallbackUsername(USER)).toMatch(/^[a-z0-9_]{3,24}$/);
    expect(fallbackDisplayName("  Alex   Rivera \u0007 ")).toBe("Alex Rivera");
    expect(fallbackDisplayName("")).toBe("Listener");
    expect(fallbackDisplayName(undefined)).toBe("Listener");
    expect(fallbackDisplayName("x".repeat(80))).toHaveLength(40);
  });

  it("gives a stable colour per account", () => {
    expect(hueFromId(USER)).toBe(hueFromId(USER));
    expect(hueFromId(USER)).toBeGreaterThanOrEqual(0);
    expect(hueFromId(USER)).toBeLessThan(360);
  });

  it("formats the join date", () => {
    expect(formatMemberSince("2026-12-12T10:00:00Z")).toBe("Joined December 2026");
    expect(formatMemberSince("garbage")).toBe("");
  });
});
