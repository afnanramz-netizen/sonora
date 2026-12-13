import { describe, expect, it } from "vitest";

import {
  currentEntry,
  EMPTY_QUEUE,
  historyEntries,
  MAX_HISTORY,
  MAX_UPCOMING,
  nextIndex,
  nextRepeatMode,
  previousIndex,
  queueReducer,
  upcomingEntries,
  upcomingRoom,
  type QueueAction,
  type QueueState,
  type TrackInput,
} from "@/lib/music/player/queue";
import { parseQueue, queueStorageKey, serializeQueue } from "@/lib/music/player/queue-storage";
import { playerCapabilities, providerUrl } from "@/lib/music/player/capabilities";
import { effectiveVolume, INITIAL_PLAYBACK, playbackReducer, type PlaybackAction, type PlaybackState } from "@/lib/music/player/playback";
import { spotifyTrackEnded, spotifyUri, type SpotifyStateLike } from "@/lib/music/player/spotify-state";

const sp = (n: number): TrackInput => ({ provider: "spotify", providerId: `${String(n).padStart(2, "0")}aBcDeFgHiJkLmNoPqRst` });
const yt = (n: number): TrackInput => ({ provider: "youtube", providerId: `video${String(n).padStart(6, "0")}`.slice(0, 11) });

const run = (actions: readonly QueueAction[], from: QueueState = EMPTY_QUEUE) => actions.reduce(queueReducer, from);
const ids = (state: QueueState) => state.entries.map((entry) => entry.providerId);

describe("test helpers", () => {
  it("make valid ids", () => {
    expect(sp(1).providerId).toHaveLength(22);
    expect(yt(1).providerId).toHaveLength(11);
  });
});

describe("play now", () => {
  it("on an empty queue makes the song current and asks the player to start it", () => {
    const state = run([{ type: "playNow", track: sp(1) }]);
    expect(currentEntry(state)?.providerId).toBe(sp(1).providerId);
    expect(state.index).toBe(0);
    expect(state.startToken).toBe(1);
  });

  it("goes right after the current song and keeps the rest of the queue", () => {
    const state = run([
      { type: "enqueue", tracks: [sp(1), yt(2), sp(3)] },
      { type: "playNow", track: yt(9) },
    ]);
    expect(ids(state)).toEqual([sp(1).providerId, yt(9).providerId, yt(2).providerId, sp(3).providerId]);
    expect(currentEntry(state)?.providerId).toBe(yt(9).providerId);
    expect(historyEntries(state).map((e) => e.providerId)).toEqual([sp(1).providerId]);
    expect(upcomingEntries(state)).toHaveLength(2);
  });

  it("ignores a song with a malformed id", () => {
    const state = run([{ type: "playNow", track: { provider: "spotify", providerId: "nope" } }]);
    expect(state).toBe(EMPTY_QUEUE);
  });

  it("remembers the provider of every entry", () => {
    const state = run([{ type: "enqueue", tracks: [sp(1), yt(2)] }]);
    expect(state.entries.map((e) => e.provider)).toEqual(["spotify", "youtube"]);
  });

  it("keeps at most MAX_HISTORY earlier songs", () => {
    let state = run([{ type: "playAll", tracks: Array.from({ length: 60 }, (_, i) => sp(i)), startIndex: 50 }]);
    expect(historyEntries(state)).toHaveLength(MAX_HISTORY);
    state = run([{ type: "playNow", track: yt(1) }], state);
    expect(historyEntries(state)).toHaveLength(MAX_HISTORY);
    expect(currentEntry(state)?.providerId).toBe(yt(1).providerId);
  });
});

describe("play all", () => {
  it("replaces the queue and starts where asked", () => {
    const state = run([
      { type: "enqueue", tracks: [sp(1)] },
      { type: "playAll", tracks: [sp(5), yt(6), sp(7)], startIndex: 1 },
    ]);
    expect(ids(state)).toEqual([sp(5).providerId, yt(6).providerId, sp(7).providerId]);
    expect(state.index).toBe(1);
    expect(state.startToken).toBe(1);
  });

  it("clamps a start position that is out of range, and ignores an empty list", () => {
    expect(run([{ type: "playAll", tracks: [sp(1), sp(2)], startIndex: 99 }]).index).toBe(1);
    expect(run([{ type: "playAll", tracks: [sp(1), sp(2)], startIndex: -4 }]).index).toBe(0);
    expect(run([{ type: "playAll", tracks: [] }])).toBe(EMPTY_QUEUE);
  });

  it("never holds more than MAX_UPCOMING songs after the current one", () => {
    const state = run([{ type: "playAll", tracks: Array.from({ length: 500 }, (_, i) => sp(i % 100)) }]);
    expect(upcomingEntries(state)).toHaveLength(MAX_UPCOMING);
  });
});

describe("play next and add to queue", () => {
  it("play next puts songs right after the current one, in the order given", () => {
    const state = run([
      { type: "playAll", tracks: [sp(1), sp(2), sp(3)] },
      { type: "playNext", tracks: [yt(8), yt(9)] },
    ]);
    expect(ids(state)).toEqual([sp(1).providerId, yt(8).providerId, yt(9).providerId, sp(2).providerId, sp(3).providerId]);
  });

  it("add to queue goes to the very end", () => {
    const state = run([
      { type: "playAll", tracks: [sp(1), sp(2)] },
      { type: "enqueue", tracks: [yt(8)] },
    ]);
    expect(ids(state)[2]).toBe(yt(8).providerId);
  });

  it("an empty queue gets its first song as current, without starting it", () => {
    const state = run([{ type: "enqueue", tracks: [sp(1), sp(2)] }]);
    expect(state.index).toBe(0);
    expect(state.startToken).toBe(0);
    expect(upcomingEntries(state)).toHaveLength(1);
  });

  it("stops at the limit and reports no room", () => {
    let state = run([{ type: "playAll", tracks: Array.from({ length: MAX_UPCOMING + 1 }, (_, i) => sp(i % 100)) }]);
    expect(upcomingRoom(state)).toBe(0);
    const before = state;
    state = run([{ type: "enqueue", tracks: [yt(1)] }], state);
    expect(state).toBe(before);
    state = run([{ type: "playNext", tracks: [yt(1)] }], state);
    expect(state).toBe(before);
  });

  it("adds only as many as fit", () => {
    let state = run([{ type: "playAll", tracks: Array.from({ length: MAX_UPCOMING - 1 }, (_, i) => sp(i % 100)) }]);
    expect(upcomingRoom(state)).toBe(2);
    state = run([{ type: "enqueue", tracks: [yt(1), yt(2), yt(3)] }], state);
    expect(upcomingEntries(state)).toHaveLength(MAX_UPCOMING);
    expect(upcomingRoom(state)).toBe(0);
    expect(state.entries.at(-1)?.providerId).toBe(yt(2).providerId); // the third did not fit
  });
});

describe("moving on", () => {
  const three = run([{ type: "playAll", tracks: [sp(1), yt(2), sp(3)] }]);

  it("goes to the next song, and nowhere at the end", () => {
    expect(nextIndex(three, "skip")).toBe(1);
    expect(nextIndex(run([{ type: "jump", index: 2 }], three), "skip")).toBeNull();
    expect(nextIndex(run([{ type: "jump", index: 2 }], three), "ended")).toBeNull();
  });

  it("repeat all wraps around, repeat one replays only when a song ends", () => {
    const last = run([{ type: "jump", index: 2 }, { type: "setRepeat", repeat: "all" }], three);
    expect(nextIndex(last, "ended")).toBe(0);
    expect(nextIndex(last, "skip")).toBe(0);
    const one = run([{ type: "setRepeat", repeat: "one" }], three);
    expect(nextIndex(one, "ended")).toBe(0);
    expect(nextIndex(one, "skip")).toBe(1);
  });

  it("an empty queue has nowhere to go", () => {
    expect(nextIndex(EMPTY_QUEUE, "ended")).toBeNull();
    expect(previousIndex(EMPTY_QUEUE)).toBeNull();
  });

  it("previous is null on the first song", () => {
    expect(previousIndex(three)).toBeNull();
    expect(previousIndex(run([{ type: "jump", index: 2 }], three))).toBe(1);
  });

  it("jump starts the song (new token) and refuses a bad index", () => {
    const jumped = run([{ type: "jump", index: 1 }], three);
    expect(jumped.index).toBe(1);
    expect(jumped.startToken).toBe(three.startToken + 1);
    expect(run([{ type: "jump", index: 7 }], three)).toBe(three);
    expect(run([{ type: "jump", index: -1 }], three)).toBe(three);
    expect(run([{ type: "jump", index: 0.5 }], three)).toBe(three);
  });

  it("restart bumps the token without moving", () => {
    const again = run([{ type: "restart" }], three);
    expect(again.index).toBe(three.index);
    expect(again.startToken).toBe(three.startToken + 1);
    expect(run([{ type: "restart" }])).toBe(EMPTY_QUEUE);
  });

  it("cycles repeat off -> all -> one -> off", () => {
    expect(nextRepeatMode("off")).toBe("all");
    expect(nextRepeatMode("all")).toBe("one");
    expect(nextRepeatMode("one")).toBe("off");
  });

  it("refuses a repeat mode it does not know", () => {
    expect(run([{ type: "setRepeat", repeat: "sometimes" as never }], three)).toBe(three);
  });
});

describe("remove", () => {
  const base = run([{ type: "playAll", tracks: [sp(1), sp(2), sp(3), sp(4)], startIndex: 1 }]);

  it("removes an upcoming song", () => {
    const state = run([{ type: "remove", key: base.entries[3]!.key }], base);
    expect(ids(state)).toEqual([sp(1).providerId, sp(2).providerId, sp(3).providerId]);
    expect(state.index).toBe(1);
  });

  it("removes an earlier song and keeps the current one current", () => {
    const state = run([{ type: "remove", key: base.entries[0]!.key }], base);
    expect(currentEntry(state)?.providerId).toBe(sp(2).providerId);
    expect(state.index).toBe(0);
  });

  it("will not remove the song that is playing, or a key that is not there", () => {
    expect(run([{ type: "remove", key: base.entries[1]!.key }], base)).toBe(base);
    expect(run([{ type: "remove", key: "nope" }], base)).toBe(base);
  });
});

describe("move", () => {
  const base = run([{ type: "playAll", tracks: [sp(1), sp(2), sp(3), sp(4), sp(5)], startIndex: 1 }]);
  const key = (n: number) => base.entries[n]!.key;

  it("reorders upcoming songs", () => {
    const state = run([{ type: "move", key: key(4), toIndex: 2 }], base);
    expect(ids(state)).toEqual([sp(1).providerId, sp(2).providerId, sp(5).providerId, sp(3).providerId, sp(4).providerId]);
    expect(state.index).toBe(1);
  });

  it("cannot move a song above the current one, or move the current or earlier songs", () => {
    const state = run([{ type: "move", key: key(3), toIndex: 0 }], base);
    expect(ids(state)[2]).toBe(sp(4).providerId);
    expect(currentEntry(state)?.providerId).toBe(sp(2).providerId);
    expect(run([{ type: "move", key: key(1), toIndex: 3 }], base)).toBe(base);
    expect(run([{ type: "move", key: key(0), toIndex: 3 }], base)).toBe(base);
  });

  it("clamps past the end and ignores a no-op", () => {
    expect(ids(run([{ type: "move", key: key(2), toIndex: 99 }], base))[4]).toBe(sp(3).providerId);
    expect(run([{ type: "move", key: key(4), toIndex: 4 }], base)).toBe(base);
    expect(run([{ type: "move", key: "nope", toIndex: 3 }], base)).toBe(base);
  });
});

describe("clear and shuffle", () => {
  const base = run([{ type: "playAll", tracks: [sp(1), sp(2), sp(3), sp(4), sp(5), sp(6)], startIndex: 1 }]);

  it("clear queue keeps what is playing and what came before", () => {
    const state = run([{ type: "clearUpcoming" }], base);
    expect(ids(state)).toEqual([sp(1).providerId, sp(2).providerId]);
    expect(currentEntry(state)?.providerId).toBe(sp(2).providerId);
    expect(upcomingEntries(state)).toHaveLength(0);
  });

  it("close player empties everything, keeps the repeat choice and never reuses keys", () => {
    const withRepeat = run([{ type: "setRepeat", repeat: "all" }], base);
    const state = run([{ type: "clearAll" }], withRepeat);
    expect(state.entries).toHaveLength(0);
    expect(state.index).toBe(-1);
    expect(state.repeat).toBe("all");
    const again = run([{ type: "playNow", track: sp(9) }], state);
    expect(base.entries.map((e) => e.key)).not.toContain(again.entries[0]!.key);
  });

  it("shuffle reorders only the upcoming songs, the same way for the same seed", () => {
    const a = run([{ type: "shuffleUpcoming", seed: 7 }], base);
    const b = run([{ type: "shuffleUpcoming", seed: 7 }], base);
    expect(ids(a)).toEqual(ids(b));
    expect(ids(a).slice(0, 2)).toEqual(ids(base).slice(0, 2));
    expect([...ids(a)].sort()).toEqual([...ids(base)].sort());
    expect(ids(a)).not.toEqual(ids(base));
  });

  it("shuffle with fewer than two upcoming songs changes nothing", () => {
    const short = run([{ type: "playAll", tracks: [sp(1), sp(2)] }]);
    expect(run([{ type: "shuffleUpcoming", seed: 1 }], short)).toBe(short);
    expect(run([{ type: "shuffleUpcoming", seed: 1 }])).toBe(EMPTY_QUEUE);
  });
});

describe("saving the queue in the browser", () => {
  const state = run([
    { type: "playAll", tracks: [sp(1), yt(2), sp(3)], startIndex: 1 },
    { type: "setRepeat", repeat: "all" },
  ]);

  it("round-trips provider, id, position and repeat, with fresh keys and no autoplay", () => {
    const parsed = parseQueue(serializeQueue(state));
    expect(parsed).not.toBeNull();
    expect(parsed!.entries.map((e) => [e.provider, e.providerId])).toEqual(state.entries.map((e) => [e.provider, e.providerId]));
    expect(parsed!.index).toBe(1);
    expect(parsed!.repeat).toBe("all");
    expect(parsed!.startToken).toBe(0);
    expect(new Set(parsed!.entries.map((e) => e.key)).size).toBe(3);
    expect(parsed!.counter).toBe(3);
  });

  it("stores only providers and ids (no titles or artwork)", () => {
    const text = serializeQueue(state);
    expect(text).not.toMatch(/title|artist|artwork|album|http/i);
  });

  it("saves an empty queue and reads it back empty", () => {
    const parsed = parseQueue(serializeQueue(EMPTY_QUEUE));
    expect(parsed?.entries).toEqual([]);
    expect(parsed?.index).toBe(-1);
  });

  it("is keyed by the member", () => {
    expect(queueStorageKey("abc")).not.toBe(queueStorageKey("def"));
  });

  it("throws away anything that is not exactly right", () => {
    const good = JSON.parse(serializeQueue(state)) as Record<string, unknown>;
    const bad = (patch: Record<string, unknown>) => parseQueue(JSON.stringify({ ...good, ...patch }));
    expect(parseQueue(null)).toBeNull();
    expect(parseQueue("")).toBeNull();
    expect(parseQueue("{not json")).toBeNull();
    expect(parseQueue("[]")).toBeNull();
    expect(parseQueue("null")).toBeNull();
    expect(bad({ v: 2 })).toBeNull();
    expect(bad({ index: 9 })).toBeNull();
    expect(bad({ index: -1 })).toBeNull();
    expect(bad({ index: 1.5 })).toBeNull();
    expect(bad({ repeat: "forever" })).toBeNull();
    expect(bad({ items: "x" })).toBeNull();
    expect(bad({ items: [["s", "tooshort"]], index: 0 })).toBeNull();
    expect(bad({ items: [["x", sp(1).providerId]], index: 0 })).toBeNull();
    expect(bad({ items: [["s"]], index: 0 })).toBeNull();
    expect(bad({ items: [["s", 5]], index: 0 })).toBeNull();
    expect(bad({ items: [], index: 0 })).toBeNull();
    expect(bad({ items: Array.from({ length: 400 }, () => ["s", sp(1).providerId]), index: 0 })).toBeNull();
    expect(parseQueue("x".repeat(70_000))).toBeNull();
  });
});

describe("what each provider can do", () => {
  it("knows both providers, and only YouTube needs a visible player", () => {
    expect(playerCapabilities("spotify").needsVisibleVideo).toBe(false);
    expect(playerCapabilities("youtube").needsVisibleVideo).toBe(true);
    expect(playerCapabilities("spotify").needsSpotifyAccount).toBe(true);
    expect(playerCapabilities("youtube").needsSpotifyAccount).toBe(false);
  });

  it("links back to the provider by id, with the provider's own wording", () => {
    expect(providerUrl("spotify", "4uLU6hMCjMI75M1A2tKUQC")).toBe("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC");
    expect(providerUrl("youtube", "dQw4w9WgXcQ")).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(playerCapabilities("spotify").openLabel).toBe("Play on Spotify");
    expect(playerCapabilities("youtube").openLabel).toBe("Watch on YouTube");
  });
});

const play = (actions: readonly PlaybackAction[], from: PlaybackState = INITIAL_PLAYBACK) => actions.reduce(playbackReducer, from);
const boom = { kind: "embedding_blocked", message: "No." } as const;

describe("playback status", () => {
  it("goes loading -> playing -> paused, and clears an old error when a song begins", () => {
    let state = play([{ type: "error", error: boom }, { type: "begin" }]);
    expect(state.status).toBe("loading");
    expect(state.error).toBeNull();
    state = play([{ type: "engine", status: "playing" }, { type: "engine", status: "paused" }], state);
    expect(state.status).toBe("paused");
  });

  it("ignores news from an engine while stopped", () => {
    expect(play([{ type: "engine", status: "playing" }]).status).toBe("idle");
    expect(play([{ type: "begin" }, { type: "stop" }, { type: "engine", status: "paused" }]).status).toBe("idle");
  });

  it("keeps a failure on screen until the song really plays", () => {
    let state = play([{ type: "begin" }, { type: "error", error: boom }]);
    state = play([{ type: "engine", status: "paused" }, { type: "engine", status: "loading" }], state);
    expect(state.status).toBe("error");
    expect(state.error).toEqual(boom);
    expect(play([{ type: "engine", status: "playing" }], state).status).toBe("playing");
  });

  it("a song ending by itself returns to idle", () => {
    expect(play([{ type: "begin" }, { type: "engine", status: "playing" }, { type: "engine", status: "ended" }]).status).toBe("idle");
  });

  it("closing the video stops playback and hides the window until the next song begins", () => {
    const closed = play([{ type: "begin" }, { type: "closeVideo" }]);
    expect(closed.status).toBe("idle");
    expect(closed.videoOpen).toBe(false);
    expect(play([{ type: "begin" }], closed).videoOpen).toBe(true);
  });

  it("keeps volume between 0 and 1, and un-mutes when the volume is raised", () => {
    expect(play([{ type: "setVolume", volume: 4 }]).volume).toBe(1);
    expect(play([{ type: "setVolume", volume: -2 }]).volume).toBe(0);
    expect(play([{ type: "setVolume", volume: Number.NaN }]).volume).toBe(INITIAL_PLAYBACK.volume);
    const muted = play([{ type: "toggleMute" }]);
    expect(effectiveVolume(muted)).toBe(0);
    expect(play([{ type: "setVolume", volume: 0.4 }], muted).muted).toBe(false);
    expect(effectiveVolume(play([{ type: "setVolume", volume: 0.4 }], muted))).toBe(0.4);
  });

  it("takes the saved volume once, and ignores a missing one", () => {
    const state = play([{ type: "hydrated", volume: 0.25, muted: true }]);
    expect(state.hydrated).toBe(true);
    expect(state.volume).toBe(0.25);
    expect(state.muted).toBe(true);
    const kept = play([{ type: "hydrated", volume: null, muted: null }]);
    expect(kept.volume).toBe(INITIAL_PLAYBACK.volume);
    expect(kept.hydrated).toBe(true);
  });
});

describe("knowing that a Spotify song finished", () => {
  const uri = spotifyUri("4uLU6hMCjMI75M1A2tKUQC");
  const make = (patch: Partial<SpotifyStateLike> & { previous?: string[] }): SpotifyStateLike => ({
    paused: true,
    position: 0,
    duration: 200_000,
    track_window: { current_track: { uri }, previous_tracks: (patch.previous ?? []).map((u) => ({ uri: u })) },
    ...patch,
  });

  it("is finished when paused back at the start with the song listed as already played", () => {
    expect(spotifyTrackEnded(make({ previous: [uri] }), true)).toBe(true);
  });

  it("is finished when paused at the very end", () => {
    expect(spotifyTrackEnded(make({ position: 199_800 }), true)).toBe(true);
  });

  it("is not finished before it has played, while playing, or when simply paused part-way", () => {
    expect(spotifyTrackEnded(make({ previous: [uri] }), false)).toBe(false);
    expect(spotifyTrackEnded(make({ paused: false, position: 199_900 }), true)).toBe(false);
    expect(spotifyTrackEnded(make({ position: 60_000 }), true)).toBe(false);
    expect(spotifyTrackEnded(make({ position: 0, previous: ["spotify:track:other"] }), true)).toBe(false);
  });

  it("builds the address Spotify expects", () => {
    expect(uri).toBe("spotify:track:4uLU6hMCjMI75M1A2tKUQC");
  });
});
