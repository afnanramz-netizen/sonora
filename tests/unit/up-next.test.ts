import { describe, expect, it } from "vitest";

import { createPopularCache } from "@/lib/music/providers/youtube/popular";
import { createUpNextCache, fetchUpNext } from "@/lib/music/providers/youtube/up-next";
import { afterSongEnds } from "@/lib/music/sources/after-song";

const CHANNEL = `UC${"a".repeat(22)}`;
const video = (id: string, duration = "PT3M", embeddable = true) => ({
  id,
  snippet: { title: `Song ${id}`, channelId: CHANNEL, channelTitle: "A channel" },
  contentDetails: { duration },
  status: { embeddable },
});
const PLAYING = "playing0000";
const OWN_A = "channelAAAA";
const OWN_SHORT = "shortclip00";
const OWN_BLOCKED = "noembed0000";
const HIT = "popular0001";

function youtube(fail: "nothing" | "channel" = "nothing") {
  const asked: string[] = [];
  const fetchImpl = async (input: string) => {
    const url = new URL(input);
    asked.push(url.pathname.split("/").pop()! + (url.searchParams.has("chart") ? "?chart" : ""));
    const answer = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    if (url.pathname.endsWith("/playlistItems")) {
      if (fail === "channel") return new Response("{}", { status: 500 });
      expect(url.searchParams.get("playlistId")).toBe(`UU${"a".repeat(22)}`);
      return answer({ items: [PLAYING, OWN_A, OWN_SHORT, OWN_BLOCKED].map((videoId) => ({ contentDetails: { videoId } })) });
    }
    if (url.searchParams.get("chart")) return answer({ items: [video(HIT), video(OWN_A)] });
    if (url.searchParams.get("id") === PLAYING) return answer({ items: [video(PLAYING)] });
    return answer({ items: [video(PLAYING), video(OWN_A), video(OWN_SHORT, "PT20S"), video(OWN_BLOCKED, "PT3M", false)] });
  };
  return { fetchImpl: fetchImpl as unknown as typeof fetch, asked };
}
const ask = (tube: ReturnType<typeof youtube>, cache = createUpNextCache()) =>
  fetchUpNext({ apiKey: "k", regionCode: "IN", videoId: PLAYING }, { fetchImpl: tube.fetchImpl, cache, popularCache: createPopularCache(), nowMs: 0 });

describe("up next: suggestions after a song", () => {
  it("offers the channel's other songs first, then popular ones, without repeats, clips or blocked videos", async () => {
    const page = await ask(youtube());
    expect(page.status).toBe("ok");
    expect(page.items.map((item) => item.providerId)).toEqual([OWN_A, HIT]);
  });

  it("remembers an answer, so the same song costs nothing the second time", async () => {
    const tube = youtube();
    const cache = createUpNextCache();
    await ask(tube, cache);
    const calls = tube.asked.length;
    await ask(tube, cache);
    expect(tube.asked.length).toBe(calls);
    expect(tube.asked).not.toContain("search");
  });

  it("still suggests popular songs when the channel cannot be read", async () => {
    const page = await ask(youtube("channel"));
    expect(page.items.map((item) => item.providerId)).toEqual([HIT, OWN_A]);
  });

  it("refuses something that is not a video id without asking YouTube", async () => {
    const tube = youtube();
    const page = await fetchUpNext({ apiKey: "k", regionCode: "IN", videoId: "nope" }, { fetchImpl: tube.fetchImpl, cache: createUpNextCache() });
    expect(page.status).not.toBe("ok");
    expect(tube.asked).toEqual([]);
  });
});

describe("what follows a finished song", () => {
  const queue = [{ id: "a", providerItemId: "1" }, { id: "b", providerItemId: "2" }];

  it("is the next one in the queue", () => {
    expect(afterSongEnds({ queue, endedItemId: "a", repeatMode: "off" })).toEqual({ kind: "play", item: queue[1] });
  });
  it("is nothing at the end of the queue, unless the queue or the song repeats", () => {
    expect(afterSongEnds({ queue, endedItemId: "b", repeatMode: "off" })).toEqual({ kind: "none" });
    expect(afterSongEnds({ queue, endedItemId: "b", repeatMode: "all" })).toEqual({ kind: "play", item: queue[0] });
    expect(afterSongEnds({ queue, endedItemId: "b", repeatMode: "one" })).toEqual({ kind: "play", item: queue[1] });
  });
  it("is nothing for a song that is not in the queue", () => {
    expect(afterSongEnds({ queue, endedItemId: null, repeatMode: "all" })).toEqual({ kind: "none" });
  });
});
