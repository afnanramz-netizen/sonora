/**
 * Every route and action that used an in-memory limit now draws from the shared,
 * database-counted limit, under the right name. The shared limiter is replaced by
 * a stand-in that records the name and says "no", so each place must (a) ask for
 * its own name and (b) stop when told no.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const taken = vi.hoisted(() => [] as string[]);

vi.mock("@/lib/rate-limit/shared", () => ({
  API_BUCKETS: {},
  takeShared: async (bucket: string) => {
    taken.push(bucket);
    return { allowed: false, retryAfterSec: 60 };
  },
}));
vi.mock("@/config/env.public", () => ({ isSupabaseConfigured: () => true, getSupabasePublicConfig: () => ({ url: "https://p.supabase.co", publishableKey: "pk" }) }));
vi.mock("@/config/env.server", () => ({ getGiphyConfig: () => ({ apiKey: "k" }), getSpotifyConfig: () => null, getCookieSecret: () => null, getVoiceIceConfig: () => ({}) }));
vi.mock("@/lib/auth/session", () => ({ getAuthUser: async () => ({ id: "aaaaaaaa-0000-4000-8000-000000000001", email: "a@example.com", emailVerified: true, signupName: null }) }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({}) }));

import { GET as gifs } from "@/app/api/v1/chat/gifs/route";
import { GET as ice } from "@/app/api/v1/voice/ice/route";
import { checkFriendRequestAllowance } from "@/features/friends/limits";
import { requireMember } from "@/features/library/require-member";
import { guardLibraryRequest, guardMusicRequest } from "@/lib/music/search/route-guard";

const HOST = "sonora.test";
const request = (path: string) => new NextRequest(`http://${HOST}${path}`, { headers: { origin: `http://${HOST}` } });

beforeEach(() => {
  taken.length = 0;
});

describe("which allowance each place draws from, and that a 'no' stops it", () => {
  it("music search", async () => {
    const guard = await guardMusicRequest(request("/api/v1/music/search?q=a"));
    expect(taken).toEqual(["music_search"]);
    expect(guard.ok).toBe(false);
    if (!guard.ok) {
      expect(guard.response.status).toBe(429);
      expect(guard.response.headers.get("Retry-After")).toBe("60");
    }
  });

  it("library reads", async () => {
    const guard = await guardLibraryRequest(request("/api/v1/library/liked"));
    expect(taken).toEqual(["library_read"]);
    expect(guard.ok).toBe(false);
  });

  it("every member action (saves, rooms, social, feed, settings)", async () => {
    const who = await requireMember();
    expect(taken).toEqual(["member_action"]);
    expect("failure" in who && who.failure.error.code).toBe("rate_limited");
  });

  it("friend requests", async () => {
    const refused = await checkFriendRequestAllowance("aaaaaaaa-0000-4000-8000-000000000001");
    expect(taken).toEqual(["friend_request"]);
    expect(refused?.error.code).toBe("rate_limited");
  });

  it("GIF search", async () => {
    const response = await gifs(request("/api/v1/chat/gifs?q=cats"));
    expect(taken).toEqual(["gif_search"]);
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
  });

  it("voice server lookups", async () => {
    const response = await ice(request("/api/v1/voice/ice?roomId=11111111-1111-4111-8111-111111111111"));
    expect(taken).toEqual(["voice_ice"]);
    expect(response.status).toBe(429);
  });
});
