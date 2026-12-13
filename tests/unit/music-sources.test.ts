import { describe, expect, it } from "vitest";

import {
  MUSIC_SOURCE_IDS,
  checkRoomSource,
  getSourceCapabilities,
  isMusicSourceId,
  listSourceCapabilities,
} from "@/lib/music/sources/capabilities";
import {
  cleanQueueLabel,
  externalItemUrl,
  parseQueueInput,
  parseSpotifyTrackId,
  parseYouTubeVideoId,
} from "@/lib/music/sources/queue-input";

describe("source capabilities", () => {
  it("describes exactly the three sources", () => {
    expect([...MUSIC_SOURCE_IDS]).toEqual(["sonora", "spotify", "youtube"]);
    expect(listSourceCapabilities().map((source) => source.id)).toEqual([...MUSIC_SOURCE_IDS]);
  });

  it("recognises only real source ids", () => {
    expect(isMusicSourceId("spotify")).toBe(true);
    expect(isMusicSourceId("tidal")).toBe(false);
    expect(isMusicSourceId(undefined)).toBe(false);
  });

  it("never claims Spotify is synchronized or keeps shared playback state", () => {
    const spotify = getSourceCapabilities("spotify");
    expect(spotify.playbackMode).toBe("individual");
    expect(spotify.sharedPlaybackState).toBe(false);
    expect(spotify.needsSpotifyAccount).toBe(true);
    expect(spotify.queueKeeps).toBe("item_id_only");
  });

  it("treats YouTube as coordinated, visible-player and private-only", () => {
    const youtube = getSourceCapabilities("youtube");
    expect(youtube.playbackMode).toBe("coordinated");
    expect(youtube.requiresVisiblePlayer).toBe(true);
    expect(youtube.roomVisibility).toBe("private_only");
    expect(youtube.sharedPlaybackState).toBe(true);
  });

  it("marks SONORA Music as coming soon, because no licensed audio exists", () => {
    const sonora = getSourceCapabilities("sonora");
    expect(sonora.availability).toBe("coming_soon");
    expect(sonora.limitations.join(" ")).toMatch(/no licensed music/i);
  });

  it("only gives shared playback state to sources that can honour it", () => {
    for (const source of listSourceCapabilities()) {
      expect(source.sharedPlaybackState).toBe(source.playbackMode !== "individual");
    }
  });
});

describe("checkRoomSource", () => {
  it("allows Spotify in public and private rooms", () => {
    expect(checkRoomSource("spotify", false)).toEqual({ ok: true });
    expect(checkRoomSource("spotify", true)).toEqual({ ok: true });
  });

  it("allows YouTube only in private rooms", () => {
    expect(checkRoomSource("youtube", true)).toEqual({ ok: true });
    const result = checkRoomSource("youtube", false);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/private/i);
  });

  it("refuses SONORA Music while it is coming soon", () => {
    const result = checkRoomSource("sonora", true);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/coming soon/i);
  });
});

describe("parseYouTubeVideoId", () => {
  const ID = "dQw4w9WgXcQ";

  it.each([
    ID,
    `https://www.youtube.com/watch?v=${ID}`,
    `https://www.youtube.com/watch?v=${ID}&t=42s&list=PL123`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}`,
    `youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube-nocookie.com/embed/${ID}`,
    `  https://www.youtube.com/live/${ID}  `,
  ])("finds the id in %s", (input) => {
    expect(parseYouTubeVideoId(input)).toBe(ID);
  });

  it.each([
    "",
    "not a link",
    "https://www.youtube.com/playlist?list=PL123",
    "https://www.youtube.com/watch?v=short",
    "https://evil.example/watch?v=dQw4w9WgXcQ",
    "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
    "javascript:alert(1)",
    "ftp://www.youtube.com/watch?v=dQw4w9WgXcQ",
  ])("rejects %s", (input) => {
    expect(parseYouTubeVideoId(input)).toBeNull();
  });
});

describe("parseSpotifyTrackId", () => {
  const ID = "4uLU6hMCjMI75M1A2tKUQC";

  it.each([
    `spotify:track:${ID}`,
    `https://open.spotify.com/track/${ID}`,
    `https://open.spotify.com/track/${ID}?si=0123456789abcdef`,
    `https://open.spotify.com/intl-de/track/${ID}`,
    `open.spotify.com/track/${ID}`,
  ])("finds the id in %s", (input) => {
    expect(parseSpotifyTrackId(input)).toBe(ID);
  });

  it.each([
    "",
    "spotify:album:4uLU6hMCjMI75M1A2tKUQC",
    `https://open.spotify.com/album/${ID}`,
    `https://open.spotify.com/track/short`,
    `https://example.com/track/${ID}`,
    `https://open.spotify.com.evil.example/track/${ID}`,
  ])("rejects %s", (input) => {
    expect(parseSpotifyTrackId(input)).toBeNull();
  });
});

describe("parseQueueInput", () => {
  it("builds a YouTube entry with an optional cleaned title", () => {
    const result = parseQueueInput("youtube", "https://youtu.be/dQw4w9WgXcQ", "  Never   Gonna\nGive You Up  ");
    expect(result).toEqual({
      ok: true,
      item: { provider: "youtube", providerItemId: "dQw4w9WgXcQ", label: "Never Gonna Give You Up" },
    });
  });

  it("keeps only the id for Spotify, even if a title is supplied", () => {
    const result = parseQueueInput("spotify", "spotify:track:4uLU6hMCjMI75M1A2tKUQC", "A title that must be dropped");
    expect(result).toEqual({
      ok: true,
      item: { provider: "spotify", providerItemId: "4uLU6hMCjMI75M1A2tKUQC", label: null },
    });
  });

  it("explains when a Spotify link is not a single track", () => {
    const result = parseQueueInput("spotify", "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/one track at a time/i);
  });

  it("refuses to add anything to SONORA Music", () => {
    const result = parseQueueInput("sonora", "anything");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/coming soon/i);
  });

  it("refuses empty and oversized input", () => {
    expect(parseQueueInput("youtube", "   ").ok).toBe(false);
    expect(parseQueueInput("youtube", "x".repeat(301)).ok).toBe(false);
  });

  it("does not accept a YouTube link for a Spotify room or the other way round", () => {
    expect(parseQueueInput("spotify", "https://youtu.be/dQw4w9WgXcQ").ok).toBe(false);
    expect(parseQueueInput("youtube", "spotify:track:4uLU6hMCjMI75M1A2tKUQC").ok).toBe(false);
  });
});

describe("cleanQueueLabel", () => {
  it("returns null for nothing or blank text", () => {
    expect(cleanQueueLabel(null)).toBeNull();
    expect(cleanQueueLabel("   \n\t ")).toBeNull();
  });

  it("strips control characters and limits the length", () => {
    expect(cleanQueueLabel("a\u0000b\u0007c")).toBe("a b c");
    expect(cleanQueueLabel("x".repeat(200))).toHaveLength(80);
  });
});

describe("externalItemUrl", () => {
  it("links to the provider's own page, never to a copy", () => {
    expect(externalItemUrl("youtube", "dQw4w9WgXcQ")).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(externalItemUrl("spotify", "4uLU6hMCjMI75M1A2tKUQC")).toBe(
      "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC",
    );
    expect(externalItemUrl("spotify", "bad")).toBeNull();
    expect(externalItemUrl("sonora", "anything")).toBeNull();
  });
});
