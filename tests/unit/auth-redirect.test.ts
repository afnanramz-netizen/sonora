import { describe, expect, it } from "vitest";

import { DEFAULT_SIGNED_IN_PATH, loginUrlWithNext, safeNextPath } from "@/lib/auth/redirect";
import { isGuestOnlyPath, isProtectedPath } from "@/lib/auth/routes";

describe("safeNextPath", () => {
  it("keeps ordinary same-site paths, including query and hash", () => {
    expect(safeNextPath("/rooms")).toBe("/rooms");
    expect(safeNextPath("/rooms/chill-vibes?tab=chat#top")).toBe("/rooms/chill-vibes?tab=chat#top");
    expect(safeNextPath("/settings")).toBe("/settings");
  });

  it("falls back for anything missing or not a string", () => {
    expect(safeNextPath(undefined)).toBe(DEFAULT_SIGNED_IN_PATH);
    expect(safeNextPath(null)).toBe(DEFAULT_SIGNED_IN_PATH);
    expect(safeNextPath(42)).toBe(DEFAULT_SIGNED_IN_PATH);
    expect(safeNextPath("")).toBe(DEFAULT_SIGNED_IN_PATH);
  });

  it.each([
    "https://evil.example/steal",
    "http://evil.example",
    "//evil.example",
    "//evil.example/path",
    "/\\evil.example",
    "\\\\evil.example",
    "/%2F%2Fevil.example", // still a local path after decoding rules, checked below
    "javascript:alert(1)",
    "evil.example",
    "relative/path",
    "/ok\nSet-Cookie: x=1",
    "/ok\u0000",
  ])("refuses %j", (value) => {
    const result = safeNextPath(value, "/fallback");
    // Either refused outright, or (for the encoded one) a harmless local path.
    if (value === "/%2F%2Fevil.example") {
      expect(result.startsWith("/")).toBe(true);
      expect(result.startsWith("//")).toBe(false);
    } else {
      expect(result).toBe("/fallback");
    }
  });

  it("refuses very long values", () => {
    expect(safeNextPath(`/${"a".repeat(600)}`, "/fallback")).toBe("/fallback");
  });

  it("never sends people back to the sign-in pages or email-link routes (no loops)", () => {
    for (const target of ["/login", "/login?next=/x", "/signup", "/forgot-password", "/auth/confirm", "/auth/callback?code=1"]) {
      expect(safeNextPath(target, "/fallback")).toBe("/fallback");
    }
    // but pages that merely start with the same letters are fine
    expect(safeNextPath("/authors", "/fallback")).toBe("/authors");
  });

  it("allows an empty fallback so callers can detect refusal", () => {
    expect(safeNextPath("https://evil.example", "")).toBe("");
  });
});

describe("loginUrlWithNext", () => {
  it("remembers the destination, encoded", () => {
    expect(loginUrlWithNext("/rooms/abc?x=1")).toBe("/login?next=%2Frooms%2Fabc%3Fx%3D1");
  });
  it("drops unsafe destinations", () => {
    expect(loginUrlWithNext("https://evil.example")).toBe("/login");
    expect(loginUrlWithNext("/login")).toBe("/login");
  });
});

describe("route classification", () => {
  it("protects the signed-in pages and their sub-pages", () => {
    for (const path of [
      "/dashboard",
      "/discover",
      "/rooms",
      "/rooms/abc",
      "/friends",
      "/library",
      "/playlists",
      "/playlists/abc",
      "/albums/abc",
      "/artists/abc",
      "/profile",
      "/settings",
      "/settings/x",
    ]) {
      expect(isProtectedPath(path), path).toBe(true);
    }
  });

  it("leaves public pages open", () => {
    for (const path of ["/", "/login", "/signup", "/forgot-password", "/reset-password", "/auth/confirm", "/auth/callback", "/status", "/api/health"]) {
      expect(isProtectedPath(path), path).toBe(false);
    }
  });

  it("does not match look-alike prefixes", () => {
    expect(isProtectedPath("/roomsfoo")).toBe(false);
    expect(isProtectedPath("/profiles")).toBe(false);
    expect(isProtectedPath("/settings-old")).toBe(false);
    expect(isProtectedPath("/playlistsfoo")).toBe(false);
  });

  it("sends signed-in visitors away from the guest pages only", () => {
    expect(isGuestOnlyPath("/login")).toBe(true);
    expect(isGuestOnlyPath("/signup")).toBe(true);
    expect(isGuestOnlyPath("/forgot-password")).toBe(true);
    expect(isGuestOnlyPath("/reset-password")).toBe(false); // the reset link signs you in first
    expect(isGuestOnlyPath("/dashboard")).toBe(false);
  });
});
