import { describe, expect, it, vi } from "vitest";

import { createYouTubeCache } from "@/lib/music/providers/youtube/search";
import { searchProvider, type SpotifyAccess } from "@/lib/music/search/service";
import type { FetchLike } from "@/lib/music/spotify/api";

const request = (source: "sonora" | "spotify" | "youtube", type: "track" | "artist" | "album" | "playlist" = "track") => ({ source, type, q: "hello" });
const noSpotify = async (): Promise<SpotifyAccess> => {
  throw new Error("Spotify must not be asked for");
};

describe("searchProvider", () => {
  it("answers SONORA with 'coming soon' and never any result", async () => {
    for (const type of ["track", "artist", "album", "playlist"] as const) {
      const page = await searchProvider(request("sonora", type), { spotifyAccess: noSpotify, youtubeApiKey: "k" });
      expect(page).toMatchObject({ source: "sonora", status: "coming_soon", items: [], nextCursor: null });
    }
  });

  it.each([
    [{ kind: "not_configured" }, "not_configured"],
    [{ kind: "not_connected" }, "not_connected"],
    [{ kind: "reconnect" }, "reconnect"],
    [{ kind: "unavailable" }, "unavailable"],
  ] as const)("does not call Spotify when the member's access is %j", async (access, status) => {
    const fetchImpl = vi.fn<FetchLike>();
    const page = await searchProvider(request("spotify"), { spotifyAccess: async () => access, youtubeApiKey: null, fetchImpl });
    expect(page.status).toBe(status);
    expect(page.items).toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("searches Spotify with the member's token when they are connected", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => new Response(JSON.stringify({ tracks: { items: [], next: null } }), { status: 200 }));
    const page = await searchProvider(request("spotify"), {
      spotifyAccess: async () => ({ kind: "ok", accessToken: "member-token" }),
      youtubeApiKey: null,
      fetchImpl,
    });
    expect(page.status).toBe("ok");
    expect((fetchImpl.mock.calls[0]![1]?.headers as Record<string, string>).Authorization).toBe("Bearer member-token");
  });

  it("never asks YouTube or Spotify for something it does not need", async () => {
    const fetchImpl = vi.fn<FetchLike>();
    const youtube = await searchProvider(request("youtube"), { spotifyAccess: noSpotify, youtubeApiKey: null, fetchImpl });
    expect(youtube).toMatchObject({ source: "youtube", status: "not_configured" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("says YouTube has no artists or albums even when no key is set", async () => {
    const fetchImpl = vi.fn<FetchLike>();
    for (const type of ["artist", "album"] as const) {
      const page = await searchProvider(request("youtube", type), { spotifyAccess: noSpotify, youtubeApiKey: null, fetchImpl });
      expect(page.status).toBe("unsupported");
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("searches YouTube when a key is set", async () => {
    const fetchImpl = vi.fn<FetchLike>(async (url) =>
      url.includes("/search?")
        ? new Response(JSON.stringify({ items: [{ id: { videoId: "aaaaaaaaaaa" }, snippet: { title: "T", channelTitle: "C" } }] }), { status: 200 })
        : new Response(JSON.stringify({ items: [] }), { status: 200 }),
    );
    const page = await searchProvider(request("youtube"), {
      spotifyAccess: noSpotify,
      youtubeApiKey: "k",
      fetchImpl,
      youtubeCache: createYouTubeCache(),
    });
    expect(page).toMatchObject({ source: "youtube", status: "ok" });
    expect(page.items).toHaveLength(1);
  });
});
