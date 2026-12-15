/**
 * The Spotify route guard with the cookie secret set (Phase 11A). Proves the secret really
 * reaches both ends: a sealed connection cookie is read by the token lookup, a refreshed
 * connection is written back sealed, and without the secret a sealed cookie is simply "not
 * connected" while the old readable cookie keeps working.
 */
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({ secret: null as string | null }));

vi.mock("@/config/env.public", () => ({ isSupabaseConfigured: () => true }));
vi.mock("@/config/env.server", () => ({
  getSpotifyConfig: () => ({ clientId: "client-id-123", redirectUri: "http://127.0.0.1:3000/auth/spotify/callback" }),
  getCookieSecret: () => state.secret,
}));
vi.mock("@/config/site", () => ({ getAppUrl: () => "http://127.0.0.1:3000" }));
vi.mock("@/lib/auth/session", () => ({ getAuthUser: async () => null }));

import { applyTokenResponse, SPOTIFY_CONNECTION_COOKIE, serializeConnection } from "@/lib/music/spotify/connection";
import { SEALED_PREFIX } from "@/lib/music/spotify/seal";
import { cookieContextFor, getUsableAccessToken } from "@/lib/music/spotify/route-guard";

const USER = "aaaaaaaa-0000-4000-8000-000000000001";
const SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef";
const user = { id: USER, email: "a@example.com", emailVerified: true, signupName: null };
const config = { clientId: "client-id-123", redirectUri: "http://127.0.0.1:3000/auth/spotify/callback" };

const requestWith = (cookie: string) => new NextRequest("http://127.0.0.1:3000/api/v1/music/search", { headers: { cookie: `${SPOTIFY_CONNECTION_COOKIE}=${cookie}` } });
const connection = (expiresInSec: number) =>
  applyTokenResponse(null, USER, { access_token: "FRESH-ACCESS-TOKEN-1234", refresh_token: "OLD-REFRESH-TOKEN-1234567", expires_in: expiresInSec, scope: "streaming" }, Date.now())!;
const guardFor = (request: NextRequest) => ({ ok: true as const, user, config, context: cookieContextFor(request) });

beforeEach(() => {
  state.secret = SECRET;
});
afterEach(() => vi.unstubAllGlobals());

describe("the cookie context", () => {
  it("carries the secret when one is set, and nothing when not", () => {
    expect(cookieContextFor(requestWith("x")).secret).toBe(SECRET);
    state.secret = null;
    expect(cookieContextFor(requestWith("x")).secret).toBeNull();
  });
});

describe("reading the connection", () => {
  it("opens a sealed cookie with the secret and hands back the access token", async () => {
    const request = requestWith(serializeConnection(connection(3600), SECRET));
    const result = await getUsableAccessToken(request, guardFor(request));
    expect(result).toMatchObject({ ok: true, accessToken: "FRESH-ACCESS-TOKEN-1234" });
  });

  it("reads a sealed cookie as 'not connected' when the secret is gone or different", async () => {
    const sealed = serializeConnection(connection(3600), SECRET);
    for (const secret of [null, `${SECRET}x`]) {
      state.secret = secret;
      const request = requestWith(sealed);
      const result = await getUsableAccessToken(request, guardFor(request));
      expect(result).toMatchObject({ ok: false, reason: "not_connected" });
    }
  });

  it("still reads the readable cookie from before sealing", async () => {
    const request = requestWith(serializeConnection(connection(3600)));
    expect(await getUsableAccessToken(request, guardFor(request))).toMatchObject({ ok: true, accessToken: "FRESH-ACCESS-TOKEN-1234" });
  });
});

describe("writing the connection after a refresh", () => {
  it("seals the refreshed connection when the secret is set, and leaves it readable when not", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ access_token: "NEW-ACCESS-TOKEN-5678901", refresh_token: "NEW-REFRESH-TOKEN-5678901", expires_in: 3600, token_type: "Bearer" }), { status: 200 })),
    );
    const nearlyExpired = connection(10); // inside the one-minute margin: must refresh
    const request = requestWith(serializeConnection(nearlyExpired, SECRET));
    const sealed = await getUsableAccessToken(request, guardFor(request));
    expect(sealed).toMatchObject({ ok: true, accessToken: "NEW-ACCESS-TOKEN-5678901" });
    expect(sealed.ok && sealed.cookie?.value.startsWith(SEALED_PREFIX)).toBe(true);
    expect(sealed.ok && sealed.cookie?.value).not.toContain("NEW-REFRESH");

    state.secret = null;
    const plainRequest = requestWith(serializeConnection(nearlyExpired));
    const plain = await getUsableAccessToken(plainRequest, guardFor(plainRequest));
    expect(plain.ok && plain.cookie?.value.startsWith(SEALED_PREFIX)).toBe(false);
  });
});
