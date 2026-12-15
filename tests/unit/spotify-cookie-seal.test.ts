/**
 * Sealing the Spotify connection cookie (Phase 11A). Proves: a sealed cookie
 * reads back; it is not readable text; a changed byte, a wrong secret, another
 * member's cookie or a missing secret all read as "not connected"; the
 * unsealed cookie from before is still understood; and without a secret
 * nothing changes from the old behaviour.
 */
import { describe, expect, it } from "vitest";

import { connectionCookie } from "@/lib/music/spotify/cookies";
import { applyTokenResponse, parseConnection, serializeConnection } from "@/lib/music/spotify/connection";
import { SEALED_PREFIX, openCookie, sealCookie } from "@/lib/music/spotify/seal";

const USER = "aaaaaaaa-0000-4000-8000-000000000001";
const OTHER = "bbbbbbbb-0000-4000-8000-000000000002";
const SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef";
const connection = applyTokenResponse(null, USER, { access_token: "ACCESS-TOKEN-VALUE-123456", refresh_token: "REFRESH-TOKEN-VALUE-123456", expires_in: 3600, scope: "streaming" }, 1_800_000_000_000)!;

describe("seal and open", () => {
  it("round-trips text and gives a different sealed value every time", () => {
    const a = sealCookie("hello", SECRET);
    const b = sealCookie("hello", SECRET);
    expect(a).not.toBe(b);
    expect(a.startsWith(SEALED_PREFIX)).toBe(true);
    expect(openCookie(a, SECRET)).toBe("hello");
    expect(openCookie(b, SECRET)).toBe("hello");
  });

  it("refuses a wrong secret, an edited value, a short value and a value that is not sealed", () => {
    const sealed = sealCookie("hello", SECRET);
    expect(openCookie(sealed, `${SECRET}x`)).toBeNull();
    const edited = sealed.slice(0, -2) + (sealed.endsWith("AA") ? "BB" : "AA");
    expect(openCookie(edited, SECRET)).toBeNull();
    for (let i = SEALED_PREFIX.length; i < sealed.length; i += 7) {
      const flipped = sealed.slice(0, i) + (sealed[i] === "A" ? "B" : "A") + sealed.slice(i + 1);
      expect(openCookie(flipped, SECRET), `byte ${i}`).toBeNull();
    }
    expect(openCookie(`${SEALED_PREFIX}abc`, SECRET)).toBeNull();
    expect(openCookie("plain", SECRET)).toBeNull();
    expect(openCookie("", SECRET)).toBeNull();
  });
});

describe("the connection cookie", () => {
  it("is sealed when a secret is set: no token is readable in it, and it reads back", () => {
    const value = serializeConnection(connection, SECRET);
    expect(value.startsWith(SEALED_PREFIX)).toBe(true);
    const asText = Buffer.from(value.slice(SEALED_PREFIX.length), "base64url").toString("latin1");
    expect(value).not.toContain("REFRESH-TOKEN");
    expect(asText).not.toContain("REFRESH-TOKEN");
    expect(parseConnection(value, USER, SECRET)).toEqual(connection);
  });

  it("reads as 'not connected' with another member's id, without the secret, or with a different secret", () => {
    const value = serializeConnection(connection, SECRET);
    expect(parseConnection(value, OTHER, SECRET)).toBeNull();
    expect(parseConnection(value, USER, null)).toBeNull();
    expect(parseConnection(value, USER, undefined)).toBeNull();
    expect(parseConnection(value, USER, `${SECRET}x`)).toBeNull();
  });

  it("still understands the readable cookie from before sealing, with or without a secret", () => {
    const old = serializeConnection(connection);
    expect(Buffer.from(old, "base64url").toString("utf8")).toContain("REFRESH-TOKEN-VALUE-123456");
    expect(parseConnection(old, USER)).toEqual(connection);
    expect(parseConnection(old, USER, SECRET)).toEqual(connection);
    expect(parseConnection(old, OTHER, SECRET)).toBeNull();
  });

  it("is written sealed by the cookie builder when the context carries the secret, and as before when not", () => {
    const sealed = connectionCookie(connection, { secure: true, sessionOnly: false, secret: SECRET });
    expect(sealed.value.startsWith(SEALED_PREFIX)).toBe(true);
    expect(sealed).toMatchObject({ httpOnly: true, sameSite: "lax", secure: true, path: "/" });
    const plain = connectionCookie(connection, { secure: true, sessionOnly: false });
    expect(plain.value.startsWith(SEALED_PREFIX)).toBe(false);
    expect(plain.value).toBe(serializeConnection(connection));
  });

  it("fits in a cookie (browsers allow about 4 KB)", () => {
    const big = { ...connection, accessToken: "A".repeat(900), refreshToken: "R".repeat(900) };
    expect(serializeConnection(big, SECRET).length).toBeLessThan(3800);
  });
});
