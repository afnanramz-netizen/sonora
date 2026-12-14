/**
 * The Insights actions and the genre route, called as real functions with the
 * login, the database and Spotify replaced by fakes. Proves: who is asking is
 * checked first, input is checked again, only the person's own listened songs are
 * ever asked about on Spotify, genres are computed from what Spotify answers and
 * are never stored, every failure is plain words, and no token or raw text leaks.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  member: { userId: "aaaaaaaa-0000-4000-8000-000000000001" } as { userId: string } | { failure: { ok: false; error: { code: string; message: string } } },
  guard: { ok: true as boolean, user: { id: "aaaaaaaa-0000-4000-8000-000000000001" } },
  calls: [] as { name: string; args: Record<string, unknown> }[],
  rpc: { data: null as unknown, error: null as null | { code?: string; message?: string } },
  access: { kind: "ok", accessToken: "SECRET-SPOTIFY-TOKEN" } as { kind: string; accessToken?: string },
  trackLookups: [] as string[][],
  artistLookups: [] as string[][],
  tracks: new Map<string, unknown>(),
  artists: new Map<string, unknown>(),
}));

vi.mock("@/config/env.public", () => ({ getSupabasePublicConfig: () => ({ url: "https://p.supabase.co", publishableKey: "pk" }), isSupabaseConfigured: () => true }));
vi.mock("@/features/library/require-member", () => ({ requireMember: async () => state.member }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    rpc: async (name: string, args: Record<string, unknown>) => {
      state.calls.push({ name, args });
      return state.rpc;
    },
  }),
}));
vi.mock("@/lib/music/search/route-guard", () => ({
  guardLibraryRequest: async () => (state.guard.ok ? { ok: true, user: state.guard.user } : { ok: false, response: new Response(JSON.stringify({ ok: false, error: { code: "unauthenticated", message: "Sign in" } }), { status: 401 }) }),
  resolveSpotifyAccess: async () => ({ access: state.access, cookie: undefined }),
}));
vi.mock("@/lib/music/providers/spotify/lookup", () => ({
  lookupSpotifyTracks: async (_token: string, ids: string[]) => {
    state.trackLookups.push([...ids]);
    return new Map(ids.map((id) => [id, state.tracks.get(id) ?? { status: "not_found" }]));
  },
}));
vi.mock("@/lib/music/providers/spotify/catalog", () => ({
  lookupSpotifyArtists: async (_token: string, ids: string[]) => {
    state.artistLookups.push([...ids]);
    return new Map(ids.map((id) => [id, state.artists.get(id) ?? { status: "not_found" }]));
  },
}));

import { GET } from "@/app/api/v1/insights/genres/route";
import { clearListeningHistoryAction, setTimeZoneAction } from "@/features/insights/actions";

const SONG = (n: number) => `${"S".repeat(20)}${String(n).padStart(2, "0")}`;
const ARTIST = (n: number) => `${"A".repeat(19)}${String(n).padStart(3, "0")}`;
const track = (artistIds: string[]) => ({ status: "ok", track: { providerMeta: { provider: "spotify", uri: "x", artistIds } } });
const artist = (genres: string[]) => ({ status: "ok", value: { genres } });
const request = (query = "from=2026-12-01&to=2026-12-14") => new NextRequest(`http://sonora.test/api/v1/insights/genres?${query}`, { headers: { origin: "http://sonora.test" } });
const json = async (response: Response) => (await response.json()) as { ok: boolean; data?: Record<string, unknown>; error?: { code: string; message: string } };

beforeEach(() => {
  state.member = { userId: "aaaaaaaa-0000-4000-8000-000000000001" };
  state.guard = { ok: true, user: { id: "aaaaaaaa-0000-4000-8000-000000000001" } };
  state.calls = [];
  state.rpc = { data: [], error: null };
  state.access = { kind: "ok", accessToken: "SECRET-SPOTIFY-TOKEN" };
  state.trackLookups = [];
  state.artistLookups = [];
  state.tracks = new Map();
  state.artists = new Map();
});

describe("the time zone action", () => {
  it("sends only the zone to the database function and returns what it saved", async () => {
    state.rpc = { data: "Europe/Berlin", error: null };
    expect(await setTimeZoneAction({ zone: "Europe/Berlin", extra: "x" })).toEqual({ ok: true, data: { zone: "Europe/Berlin" } });
    expect(state.calls).toEqual([{ name: "set_my_time_zone", args: { p_zone: "Europe/Berlin" } }]);
  });

  it("refuses anything that is not shaped like a zone, without asking the database", async () => {
    for (const bad of [{}, { zone: "" }, { zone: "a b" }, { zone: "x;drop" }, { zone: 5 }, null, "UTC"]) expect((await setTimeZoneAction(bad)).ok, JSON.stringify(bad)).toBe(false);
    expect(state.calls).toEqual([]);
  });

  it("stops at once for someone who is not signed in", async () => {
    state.member = { failure: { ok: false, error: { code: "unauthenticated", message: "Your session has ended. Sign in again to continue." } } };
    expect(await setTimeZoneAction({ zone: "UTC" })).toMatchObject({ ok: false, error: { code: "unauthenticated" } });
    expect(state.calls).toEqual([]);
  });

  it("explains an unknown zone and hides raw database text", async () => {
    state.rpc = { data: null, error: { code: "22023", message: "invalid_time_zone" } };
    expect(await setTimeZoneAction({ zone: "Mars/Base" })).toMatchObject({ ok: false, error: { code: "validation_failed", message: expect.stringMatching(/not one SONORA knows/) } });
    state.rpc = { data: null, error: { code: "XX000", message: "relation secret_table does not exist" } };
    expect(JSON.stringify(await setTimeZoneAction({ zone: "UTC" }))).not.toContain("secret_table");
  });
});

describe("clearing the history", () => {
  it("calls only its own function, with nothing the browser chose", async () => {
    expect(await clearListeningHistoryAction()).toEqual({ ok: true });
    expect(state.calls).toEqual([{ name: "clear_my_listening_history", args: undefined }]);
  });

  it("stops for someone who is not signed in, and turns a refusal into a sentence", async () => {
    state.member = { failure: { ok: false, error: { code: "unauthenticated", message: "x" } } };
    expect((await clearListeningHistoryAction()).ok).toBe(false);
    expect(state.calls).toEqual([]);
    state.member = { userId: "aaaaaaaa-0000-4000-8000-000000000001" };
    state.rpc = { data: null, error: { code: "54000", message: "rate_limited" } };
    expect(await clearListeningHistoryAction()).toMatchObject({ ok: false, error: { code: "rate_limited" } });
  });
});

describe("the genre route: the checks before anything is asked", () => {
  it("passes on the guard's refusal and asks nobody anything", async () => {
    state.guard = { ok: false, user: { id: "x" } };
    expect((await GET(request())).status).toBe(401);
    expect(state.calls).toEqual([]);
  });

  it("refuses dates that do not make sense", async () => {
    for (const query of ["", "from=2026-12-01", "from=x&to=y", "from=2026-12-14&to=2026-12-01", "from=2025-01-01&to=2026-12-14", "from=2026-02-30&to=2026-03-01"]) {
      const response = await GET(request(query));
      expect(response.status, query).toBe(400);
    }
    expect(state.calls).toEqual([]);
  });

  it("reads the database for the person's own songs in that range, asking for 40 at most", async () => {
    await GET(request());
    expect(state.calls).toEqual([{ name: "get_listening_top_tracks", args: { p_from: "2026-12-01", p_to: "2026-12-14", p_limit: 40 } }]);
  });

  it("explains a database refusal in plain words", async () => {
    state.rpc = { data: null, error: { code: "PGRST202", message: "Could not find the function public.get_listening_top_tracks" } };
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect((await json(response)).error?.message).toMatch(/not available yet/);
  });
});

describe("the genre route: Spotify", () => {
  const rows = (...songs: [number, number][]) => songs.map(([n, seconds]) => ({ provider: "spotify", track_id: SONG(n), seconds }));

  it("says 'empty' without calling Spotify when nothing was listened", async () => {
    state.rpc = { data: [], error: null };
    const body = await json(await GET(request()));
    expect(body.data).toMatchObject({ status: "empty", genres: [], songs: 0 });
    expect(state.trackLookups).toEqual([]);
  });

  it("explains a missing Spotify connection and still reports the totals", async () => {
    state.rpc = { data: rows([1, 600], [2, 300]), error: null };
    for (const [kind, expected] of [["not_connected", /Connect your Spotify/], ["reconnect", /connection has ended/], ["not_allowed", /tester list/], ["unavailable", /did not answer/], ["not_configured", /did not answer/]] as const) {
      state.access = { kind };
      const body = await json(await GET(request()));
      expect(body.data, kind).toMatchObject({ genres: [], songs: 2, totalSeconds: 900 });
      expect(body.data?.message, kind).toMatch(expected);
    }
    expect(state.trackLookups).toEqual([]);
  });

  it("asks Spotify only about the songs the database returned, and only well-formed ids", async () => {
    state.rpc = { data: [...rows([1, 100]), { track_id: "not-an-id", seconds: 50 }, { track_id: SONG(2) }, null, "text"], error: null };
    state.tracks.set(SONG(1), track([ARTIST(1)]));
    state.artists.set(ARTIST(1), artist(["jazz"]));
    await GET(request());
    expect(state.trackLookups).toEqual([[SONG(1)]]);
    expect(state.artistLookups).toEqual([[ARTIST(1)]]);
  });

  it("adds up genres from what Spotify answers, weighting by seconds", async () => {
    state.rpc = { data: rows([1, 600], [2, 300], [3, 100]), error: null };
    state.tracks.set(SONG(1), track([ARTIST(1)]));
    state.tracks.set(SONG(2), track([ARTIST(2), ARTIST(3)]));
    state.tracks.set(SONG(3), track([ARTIST(4)]));
    state.artists.set(ARTIST(1), artist(["Indie", "pop"]));
    state.artists.set(ARTIST(2), artist(["pop"]));
    state.artists.set(ARTIST(3), artist(["dance"]));
    state.artists.set(ARTIST(4), artist([]));
    const body = await json(await GET(request()));
    expect(body.data).toMatchObject({
      status: "ok",
      message: null,
      genres: [
        { genre: "pop", seconds: 900 },
        { genre: "indie", seconds: 600 },
        { genre: "dance", seconds: 300 },
      ],
      songs: 3,
      coveredSongs: 2,
      coveredSeconds: 900,
      totalSeconds: 1000,
    });
  });

  it("tells you when Spotify slows down instead of showing an empty chart", async () => {
    state.rpc = { data: rows([1, 600]), error: null };
    state.tracks.set(SONG(1), { status: "rate_limited" });
    expect((await json(await GET(request()))).data).toMatchObject({ status: "rate_limited", genres: [] });
    state.tracks.set(SONG(1), track([ARTIST(1)]));
    state.artists.set(ARTIST(1), { status: "rate_limited" });
    expect((await json(await GET(request()))).data).toMatchObject({ status: "rate_limited", genres: [] });
  });

  it("looks up at most 80 artists", async () => {
    state.rpc = { data: rows(...Array.from({ length: 40 }, (_, i) => [i, 100 - i] as [number, number])), error: null };
    for (let i = 0; i < 40; i += 1) state.tracks.set(SONG(i), track([ARTIST(i * 3), ARTIST(i * 3 + 1), ARTIST(i * 3 + 2)]));
    await GET(request());
    expect(state.artistLookups[0]!).toHaveLength(80);
  });

  it("never sends the Spotify token to the browser, and stores nothing", async () => {
    state.rpc = { data: rows([1, 600]), error: null };
    state.tracks.set(SONG(1), track([ARTIST(1)]));
    state.artists.set(ARTIST(1), artist(["jazz"]));
    const text = await (await GET(request())).text();
    expect(text).not.toContain("SECRET-SPOTIFY-TOKEN");
    expect(state.calls.map((call) => call.name)).toEqual(["get_listening_top_tracks"]);
  });
});
