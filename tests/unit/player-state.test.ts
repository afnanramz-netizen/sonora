import { describe, expect, it } from "vitest";

import {
  RESTART_THRESHOLD_SEC,
  createInitialPlayerState,
  createPlayerReducer,
  currentTrackId,
} from "@/lib/player/player-state";

const durations: Record<string, number> = { a: 100, b: 200, c: 300 };
const reducer = createPlayerReducer((id) => durations[id] ?? 180);
const start = () => createInitialPlayerState(["a", "b", "c"]);

describe("demo player reducer", () => {
  it("plays, pauses and toggles", () => {
    let state = reducer(start(), { type: "play" });
    expect(state.playing).toBe(true);
    state = reducer(state, { type: "pause" });
    expect(state.playing).toBe(false);
    expect(reducer(state, { type: "toggle" }).playing).toBe(true);
  });

  it("does nothing on an empty queue", () => {
    const empty = createInitialPlayerState([]);
    expect(reducer(empty, { type: "play" })).toBe(empty);
    expect(reducer(empty, { type: "next" })).toBe(empty);
    expect(currentTrackId(empty)).toBeUndefined();
  });

  it("only moves the clock while playing", () => {
    expect(reducer(start(), { type: "tick", deltaSec: 1 }).positionSec).toBe(0);
    const playing = reducer(start(), { type: "play" });
    expect(reducer(playing, { type: "tick", deltaSec: 1 }).positionSec).toBe(1);
    expect(reducer(playing, { type: "tick", deltaSec: -5 }).positionSec).toBe(0);
  });

  it("goes to the next track when one ends, and stops at the end of the queue", () => {
    let state = { ...reducer(start(), { type: "play" }), positionSec: 99 };
    state = reducer(state, { type: "tick", deltaSec: 1 });
    expect(currentTrackId(state)).toBe("b");
    expect(state.positionSec).toBe(0);

    const last = { ...state, index: 2, positionSec: 299, playing: true };
    const ended = reducer(last, { type: "tick", deltaSec: 1 });
    expect(currentTrackId(ended)).toBe("a");
    expect(ended.playing).toBe(false);
  });

  it("repeat 'one' restarts the same track and 'all' wraps around", () => {
    const base = { ...reducer(start(), { type: "play" }), positionSec: 99 };
    const one = reducer({ ...base, repeat: "one" }, { type: "tick", deltaSec: 1 });
    expect(currentTrackId(one)).toBe("a");
    expect(one.positionSec).toBe(0);

    const all = reducer({ ...base, index: 2, positionSec: 299, repeat: "all" }, { type: "tick", deltaSec: 1 });
    expect(currentTrackId(all)).toBe("a");
    expect(all.playing).toBe(true);
  });

  it("cycles repeat: off, all, one, off", () => {
    let state = start();
    const seen = [];
    for (let i = 0; i < 4; i += 1) {
      state = reducer(state, { type: "cycleRepeat" });
      seen.push(state.repeat);
    }
    expect(seen).toEqual(["all", "one", "off", "all"]);
  });

  it("clamps seeking to the track length", () => {
    expect(reducer(start(), { type: "seek", positionSec: 50 }).positionSec).toBe(50);
    expect(reducer(start(), { type: "seek", positionSec: 5000 }).positionSec).toBe(100);
    expect(reducer(start(), { type: "seek", positionSec: -4 }).positionSec).toBe(0);
  });

  it("'previous' restarts a track that has played a while, otherwise goes back (wrapping)", () => {
    const later = { ...start(), index: 1, positionSec: RESTART_THRESHOLD_SEC + 1 };
    const restarted = reducer(later, { type: "previous" });
    expect(currentTrackId(restarted)).toBe("b");
    expect(restarted.positionSec).toBe(0);

    expect(currentTrackId(reducer({ ...later, positionSec: 1 }, { type: "previous" }))).toBe("a");
    expect(currentTrackId(reducer({ ...start(), positionSec: 0 }, { type: "previous" }))).toBe("c");
  });

  it("shuffle never repeats the current track and is repeatable", () => {
    let state = { ...start(), shuffle: true };
    for (let i = 0; i < 12; i += 1) {
      const next = reducer(state, { type: "next" });
      expect(currentTrackId(next)).not.toBe(currentTrackId(state));
      state = next;
    }
    const again = { ...start(), shuffle: true };
    expect(reducer(again, { type: "next" })).toEqual(reducer(again, { type: "next" }));
  });

  it("loads a track: reuses it if queued, otherwise puts it first, and starts playing", () => {
    const queued = reducer(start(), { type: "load", trackId: "c" });
    expect(currentTrackId(queued)).toBe("c");
    expect(queued.queue).toEqual(["a", "b", "c"]);
    expect(queued.playing).toBe(true);

    const fresh = reducer(start(), { type: "load", trackId: "z" });
    expect(fresh.queue).toEqual(["z", "a", "b", "c"]);
    expect(currentTrackId(fresh)).toBe("z");
  });

  it("keeps volume between 0 and 1 and treats 0 as muted", () => {
    expect(reducer(start(), { type: "setVolume", volume: 4 }).volume).toBe(1);
    const silent = reducer(start(), { type: "setVolume", volume: -1 });
    expect(silent.volume).toBe(0);
    expect(silent.muted).toBe(true);
    expect(reducer(start(), { type: "toggleMute" }).muted).toBe(true);
  });

  it("likes and unlikes a track", () => {
    const liked = reducer(start(), { type: "toggleLike", trackId: "a" });
    expect(liked.liked).toEqual(["a"]);
    expect(reducer(liked, { type: "toggleLike", trackId: "a" }).liked).toEqual([]);
  });
});
