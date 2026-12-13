import { describe, expect, it, vi } from "vitest";

import {
  SpotifyAuthError,
  exchangeCodeForTokens,
  fetchSpotifyTrack,
  refreshAccessToken,
  type FetchLike,
} from "@/lib/music/spotify/api";
import {
  SPOTIFY_CONNECTION_COOKIE,
  SPOTIFY_PENDING_COOKIE,
  applyTokenResponse,
  needsRefresh,
  parseConnection,
  parsePending,
  serializeConnection,
  serializePending,
  type SpotifyConnection,
} from "@/lib/music/spotify/connection";
import {
  connectionCookie,
  expiredConnectionCookie,
  expiredPendingCookie,
  pendingCookie,
} from "@/lib/music/spotify/cookies";
import {
  SPOTIFY_SCOPES,
  buildAuthorizeUrl,
  checkSpotifyRedirectUri,
  codeChallengeFor,
  generateCodeVerifier,
  generateState,
} from "@/lib/music/spotify/pkce";
import { parseSpotifyStatus, spotifyStatusMessage, withSpotifyStatus } from "@/lib/music/spotify/status";
import { ensureFreshConnection } from "@/lib/music/spotify/token-service";

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER_USER = "22222222-2222-4222-8222-222222222222";
const NOW = 1_800_000_000_000;
const TRACK = "4uLU6hMCjMI75M1A2tKUQC";

function connection(overrides: Partial<SpotifyConnection> = {}): SpotifyConnection {
  return {
    v: 1,
    uid: USER,
    accessToken: "access-token-value-1",
    accessExpiresAt: NOW + 3_600_000,
    refreshToken: "refresh-token-value-1",
    scope: "streaming user-modify-playback-state",
    connectedAt: NOW - 1000,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("PKCE", () => {
  it("matches the published test vector for the S256 challenge (RFC 7636, appendix B)", () => {
    expect(codeChallengeFor("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });

  it("makes a long, URL-safe, never-repeating verifier and state", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const verifier = generateCodeVerifier();
      expect(verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
      expect(generateState()).toMatch(/^[A-Za-z0-9_-]{20,128}$/);
      seen.add(verifier);
    }
    expect(seen.size).toBe(20);
  });

  it("builds an address with exactly the parameters Spotify expects, and no secret", () => {
    const url = new URL(
      buildAuthorizeUrl({
        clientId: "client123",
        redirectUri: "http://127.0.0.1:3000/auth/spotify/callback",
        state: "state-value",
        codeChallenge: "challenge-value",
      }),
    );
    expect(url.origin + url.pathname).toBe("https://accounts.spotify.com/authorize");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "client123",
      response_type: "code",
      redirect_uri: "http://127.0.0.1:3000/auth/spotify/callback",
      code_challenge_method: "S256",
      code_challenge: "challenge-value",
      state: "state-value",
      scope: "streaming user-modify-playback-state",
    });
  });

  it("asks only for the two scopes it needs", () => {
    expect([...SPOTIFY_SCOPES]).toEqual(["streaming", "user-modify-playback-state"]);
  });
});

describe("checkSpotifyRedirectUri", () => {
  it.each([
    "http://127.0.0.1:3000/auth/spotify/callback",
    "http://[::1]:3000/auth/spotify/callback",
    "https://sonora.example/auth/spotify/callback",
  ])("accepts %s", (uri) => {
    expect(checkSpotifyRedirectUri(uri)).toEqual({ ok: true, uri });
  });

  it.each([
    ["http://localhost:3000/auth/spotify/callback", /localhost/],
    ["http://127.0.0.1/auth/spotify/callback", /port/],
    ["http://example.com/auth/spotify/callback", /https/],
    ["ftp://example.com/auth/spotify/callback", /https/],
    ["https://sonora.example/auth/spotify/callback/", /end with/],
    ["https://sonora.example/auth/callback", /end with/],
    ["https://sonora.example/auth/spotify/callback?x=1", /query/],
    ["not a url", /valid/],
  ])("rejects %s", (uri, message) => {
    const result = checkSpotifyRedirectUri(uri);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(message);
  });
});

describe("the stored connection", () => {
  it("round-trips for the account it belongs to", () => {
    const stored = connection();
    expect(parseConnection(serializeConnection(stored), USER)).toEqual(stored);
  });

  it("is ignored for any other account, or when damaged", () => {
    const raw = serializeConnection(connection());
    expect(parseConnection(raw, OTHER_USER)).toBeNull();
    expect(parseConnection(undefined, USER)).toBeNull();
    expect(parseConnection("not-base64-json", USER)).toBeNull();
    expect(parseConnection(Buffer.from('{"v":1}').toString("base64url"), USER)).toBeNull();
    expect(parseConnection("x".repeat(5000), USER)).toBeNull();
  });

  it("needs a refresh a minute before expiry", () => {
    expect(needsRefresh(connection({ accessExpiresAt: NOW + 120_000 }), NOW)).toBe(false);
    expect(needsRefresh(connection({ accessExpiresAt: NOW + 30_000 }), NOW)).toBe(true);
    expect(needsRefresh(connection({ accessExpiresAt: NOW - 1 }), NOW)).toBe(true);
  });

  it("keeps the old refresh token when Spotify does not send a new one", () => {
    const next = applyTokenResponse(connection(), USER, { access_token: "new-access-token-9", expires_in: 3600 }, NOW);
    expect(next).toMatchObject({
      accessToken: "new-access-token-9",
      refreshToken: "refresh-token-value-1",
      accessExpiresAt: NOW + 3_600_000,
      connectedAt: NOW - 1000,
    });
  });

  it("replaces the refresh token when Spotify sends a new one", () => {
    const next = applyTokenResponse(
      connection(),
      USER,
      { access_token: "new-access-token-9", expires_in: 3600, refresh_token: "brand-new-refresh-9" },
      NOW,
    );
    expect(next?.refreshToken).toBe("brand-new-refresh-9");
  });

  it("refuses a first sign-in that came without any refresh token", () => {
    expect(applyTokenResponse(null, USER, { access_token: "new-access-token-9", expires_in: 3600 }, NOW)).toBeNull();
  });
});

describe("a sign-in attempt in progress", () => {
  const pending = {
    v: 1 as const,
    uid: USER,
    state: "s".repeat(43),
    verifier: "v".repeat(86),
    next: "/rooms/abc",
    createdAt: NOW,
  };

  it("is accepted for ten minutes", () => {
    expect(parsePending(serializePending(pending), NOW + 5 * 60_000)).toEqual(pending);
    expect(parsePending(serializePending(pending), NOW + 11 * 60_000)).toBeNull();
  });

  it("is refused if damaged, from the future, or missing", () => {
    expect(parsePending(undefined, NOW)).toBeNull();
    expect(parsePending("garbage", NOW)).toBeNull();
    expect(parsePending(serializePending(pending), NOW - 60_000)).toBeNull();
    expect(parsePending(serializePending({ ...pending, verifier: "short" }), NOW)).toBeNull();
  });
});

describe("cookies", () => {
  const secure = { secure: true, sessionOnly: false };

  it("keeps the connection HttpOnly, same-site, for the whole site", () => {
    const cookie = connectionCookie(connection(), secure);
    expect(cookie).toMatchObject({
      name: SPOTIFY_CONNECTION_COOKIE,
      httpOnly: true,
      sameSite: "lax",
      secure: true,
      path: "/",
      maxAge: 180 * 24 * 60 * 60,
    });
  });

  it("follows the member's choice not to be remembered", () => {
    expect(connectionCookie(connection(), { secure: false, sessionOnly: true }).maxAge).toBeUndefined();
  });

  it("sends the pending cookie only to the callback route and for ten minutes", () => {
    const cookie = pendingCookie(
      { v: 1, uid: USER, state: "s".repeat(43), verifier: "v".repeat(86), next: "/rooms", createdAt: NOW },
      secure,
    );
    expect(cookie).toMatchObject({ name: SPOTIFY_PENDING_COOKIE, path: "/auth/spotify", maxAge: 600, httpOnly: true });
  });

  it("deletes with the same path it was set with", () => {
    expect(expiredConnectionCookie(secure)).toMatchObject({ name: SPOTIFY_CONNECTION_COOKIE, path: "/", maxAge: 0, value: "" });
    expect(expiredPendingCookie(secure)).toMatchObject({ name: SPOTIFY_PENDING_COOKIE, path: "/auth/spotify", maxAge: 0 });
  });
});

describe("token requests", () => {
  it("exchanges the code with the verifier and no client secret", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () =>
      jsonResponse({ access_token: "access-token-value-1", token_type: "Bearer", expires_in: 3600, refresh_token: "refresh-token-value-1", scope: "streaming" }),
    );
    const tokens = await exchangeCodeForTokens(
      { clientId: "client123", redirectUri: "http://127.0.0.1:3000/auth/spotify/callback", code: "the-code", verifier: "the-verifier" },
      fetchImpl,
    );
    expect(tokens.access_token).toBe("access-token-value-1");

    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("https://accounts.spotify.com/api/token");
    expect(init?.method).toBe("POST");
    expect(Object.fromEntries(new URLSearchParams(init?.body as URLSearchParams))).toEqual({
      grant_type: "authorization_code",
      code: "the-code",
      redirect_uri: "http://127.0.0.1:3000/auth/spotify/callback",
      client_id: "client123",
      code_verifier: "the-verifier",
    });
    const headers = new Headers(init?.headers);
    expect(headers.get("content-type")).toBe("application/x-www-form-urlencoded");
    expect(headers.has("authorization")).toBe(false);
  });

  it("refreshes with the refresh token and client id only", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => jsonResponse({ access_token: "access-token-value-2", expires_in: 3600 }));
    await refreshAccessToken({ clientId: "client123", refreshToken: "refresh-token-value-1" }, fetchImpl);
    const [, init] = fetchImpl.mock.calls[0]!;
    expect(Object.fromEntries(new URLSearchParams(init?.body as URLSearchParams))).toEqual({
      grant_type: "refresh_token",
      refresh_token: "refresh-token-value-1",
      client_id: "client123",
    });
  });

  it.each([
    [400, { error: "invalid_grant", error_description: "Authorization code expired" }, "invalid_grant"],
    [400, { error: "invalid_client" }, "invalid_client"],
    [400, { error: "unsupported_grant_type" }, "unexpected"],
    [429, {}, "temporary"],
    [503, {}, "temporary"],
  ])("maps a %i answer %j to %s", async (status, body, kind) => {
    const fetchImpl: FetchLike = async () => jsonResponse(body, status);
    await expect(exchangeCodeForTokens({ clientId: "c", redirectUri: "r", code: "x", verifier: "y" }, fetchImpl)).rejects.toMatchObject({
      name: "SpotifyAuthError",
      kind,
    });
  });

  it("treats a network failure as temporary, and a malformed answer as unexpected", async () => {
    const down: FetchLike = async () => {
      throw new Error("offline");
    };
    await expect(refreshAccessToken({ clientId: "c", refreshToken: "r" }, down)).rejects.toMatchObject({ kind: "temporary" });
    const odd: FetchLike = async () => jsonResponse({ nothing: true });
    await expect(refreshAccessToken({ clientId: "c", refreshToken: "r" }, odd)).rejects.toBeInstanceOf(SpotifyAuthError);
  });

  it("never puts secrets in the error", async () => {
    const fetchImpl: FetchLike = async () => jsonResponse({ error: "invalid_grant", error_description: "secret-ish text" }, 400);
    try {
      await exchangeCodeForTokens({ clientId: "c", redirectUri: "r", code: "super-secret-code", verifier: "super-secret-verifier" }, fetchImpl);
    } catch (error) {
      expect(String((error as Error).message)).not.toMatch(/secret/);
    }
  });
});

describe("ensureFreshConnection", () => {
  it("leaves a still-valid token alone", async () => {
    const fetchImpl = vi.fn<FetchLike>();
    const result = await ensureFreshConnection({ connection: connection(), clientId: "c", nowMs: NOW, fetchImpl });
    expect(result).toEqual({ kind: "fresh", connection: connection(), changed: false });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("refreshes an expiring token and reports that the cookie must be rewritten", async () => {
    const fetchImpl: FetchLike = async () => jsonResponse({ access_token: "access-token-value-2", expires_in: 3600 });
    const result = await ensureFreshConnection({
      connection: connection({ accessExpiresAt: NOW + 1000 }),
      clientId: "c",
      nowMs: NOW,
      fetchImpl,
    });
    expect(result).toMatchObject({ kind: "fresh", changed: true, connection: { accessToken: "access-token-value-2", refreshToken: "refresh-token-value-1" } });
  });

  it("asks for a new sign-in when Spotify rejects the refresh token", async () => {
    const fetchImpl: FetchLike = async () => jsonResponse({ error: "invalid_grant" }, 400);
    const result = await ensureFreshConnection({
      connection: connection({ accessExpiresAt: NOW - 1 }),
      clientId: "c",
      nowMs: NOW,
      fetchImpl,
    });
    expect(result).toEqual({ kind: "reconnect" });
  });

  it("keeps a token that still works a few seconds when Spotify is briefly down", async () => {
    const fetchImpl: FetchLike = async () => jsonResponse({}, 503);
    const stored = connection({ accessExpiresAt: NOW + 30_000 });
    const result = await ensureFreshConnection({ connection: stored, clientId: "c", nowMs: NOW, fetchImpl });
    expect(result).toEqual({ kind: "temporary", connection: stored });

    const expired = await ensureFreshConnection({
      connection: connection({ accessExpiresAt: NOW - 1 }),
      clientId: "c",
      nowMs: NOW,
      fetchImpl,
    });
    expect(expired).toEqual({ kind: "temporary", connection: null });
  });
});

describe("fetchSpotifyTrack", () => {
  const trackBody = {
    id: TRACK,
    name: "A Song",
    artists: [{ name: "Artist One" }, { name: "Artist Two" }],
    album: {
      name: "An Album",
      images: [
        { url: "https://i.scdn.co/image/large", width: 640 },
        { url: "https://i.scdn.co/image/medium", width: 300 },
        { url: "http://insecure.example/small", width: 64 },
      ],
    },
    duration_ms: 215_000,
  };

  it("returns the name, artists, album, cover and a link back to Spotify", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => jsonResponse(trackBody));
    const result = await fetchSpotifyTrack("access-token-value-1", TRACK, fetchImpl);
    expect(result).toEqual({
      ok: true,
      track: {
        id: TRACK,
        name: "A Song",
        artists: ["Artist One", "Artist Two"],
        album: "An Album",
        imageUrl: "https://i.scdn.co/image/medium",
        durationMs: 215_000,
        openUrl: `https://open.spotify.com/track/${TRACK}`,
      },
    });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe(`https://api.spotify.com/v1/tracks/${TRACK}`);
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer access-token-value-1");
  });

  it("never calls Spotify for something that is not a track id", async () => {
    const fetchImpl = vi.fn<FetchLike>();
    for (const bad of ["", "short", `${TRACK}/../me`, `${TRACK}?x=1`, "a".repeat(23)]) {
      expect(await fetchSpotifyTrack("t", bad, fetchImpl)).toEqual({ ok: false, reason: "invalid_id" });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [429, "rate_limited"],
    [500, "unavailable"],
  ])("reports a %i answer as %s", async (status, reason) => {
    const fetchImpl: FetchLike = async () => jsonResponse({}, status);
    expect(await fetchSpotifyTrack("t", TRACK, fetchImpl)).toEqual({ ok: false, reason });
  });

  it("rejects an answer about a different track or in the wrong shape", async () => {
    expect(await fetchSpotifyTrack("t", TRACK, async () => jsonResponse({ ...trackBody, id: "another-id" }))).toEqual({ ok: false, reason: "unavailable" });
    expect(await fetchSpotifyTrack("t", TRACK, async () => jsonResponse({ hello: "world" }))).toEqual({ ok: false, reason: "unavailable" });
  });
});

describe("sign-in result messages", () => {
  it("adds the result to a path and keeps anything already there", () => {
    expect(withSpotifyStatus("/rooms/abc", "connected")).toBe("/rooms/abc?spotify=connected");
    expect(withSpotifyStatus("/rooms/abc?tab=queue#x", "denied")).toBe("/rooms/abc?tab=queue&spotify=denied#x");
  });

  it("accepts only known results", () => {
    expect(parseSpotifyStatus("connected")).toBe("connected");
    expect(parseSpotifyStatus("<script>")).toBeNull();
    expect(parseSpotifyStatus(undefined)).toBeNull();
  });

  it("explains the personal-tier limit when sign-in fails", () => {
    expect(spotifyStatusMessage("error").text).toMatch(/tester list/);
    expect(spotifyStatusMessage("not_configured").tone).toBe("error");
  });
});
