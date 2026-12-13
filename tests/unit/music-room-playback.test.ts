import { describe, expect, it } from "vitest";

import {
  PREVIOUS_RESTART_AFTER_MS,
  isRepeatMode,
  nextRepeatMode,
  resolveRoomCommand,
  type QueueRef,
  type RepeatMode,
  type RoomCommand,
} from "@/lib/music/sources/playback-commands";
import { createInitialPlaybackState, type SyncedPlaybackState } from "@/lib/music/sync";

const NOW = 5_000_000;
const QUEUE: readonly QueueRef[] = [
  { id: "item-1", providerItemId: "dQw4w9WgXcQ" },
  { id: "item-2", providerItemId: "9bZkp7q19f0" },
  { id: "item-3", providerItemId: "kJQP7kiw5Fk" },
];
const idle = createInitialPlaybackState(NOW - 10_000);

/** The room is on QUEUE[index], and that song has been playing for `playedMs` (as of NOW). */
function playingFor(index: number, playedMs: number, status: "playing" | "paused" = "playing"): SyncedPlaybackState {
  // A playing song was anchored up to 5 s ago; the position at the anchor is whatever is left of playedMs.
  const age = status === "playing" ? Math.min(5_000, playedMs) : 0;
  return {
    revision: 4,
    track: { providerId: "youtube", providerTrackId: QUEUE[index]!.providerItemId },
    status,
    positionMs: playedMs - age,
    anchorServerTimeMs: NOW - age,
    updatedBy: "host",
  };
}

function resolve(
  command: RoomCommand,
  state: SyncedPlaybackState,
  currentItemId: string | null,
  repeatMode: RepeatMode = "off",
  queue: readonly QueueRef[] = QUEUE,
) {
  return resolveRoomCommand({ command, state, currentItemId, queue, source: "youtube", serverNowMs: NOW, actorId: "host", repeatMode });
}

describe("repeat modes", () => {
  it("go off, the whole queue, one song, off", () => {
    expect(nextRepeatMode("off")).toBe("all");
    expect(nextRepeatMode("all")).toBe("one");
    expect(nextRepeatMode("one")).toBe("off");
  });

  it("only accepts the three real modes", () => {
    for (const mode of ["off", "all", "one"]) expect(isRepeatMode(mode)).toBe(true);
    for (const mode of ["", "ALL", "forever", null, undefined, 1]) expect(isRepeatMode(mode)).toBe(false);
  });
});

describe("resolveRoomCommand: previous", () => {
  it("goes back a song when the current one has only just started", () => {
    expect(resolve({ type: "previous" }, playingFor(1, 1_500), "item-2")).toMatchObject({
      kind: "update",
      queueItemId: "item-1",
      providerItemId: "dQw4w9WgXcQ",
      state: { status: "playing", positionMs: 0, revision: 5, anchorServerTimeMs: NOW },
    });
  });

  it("restarts the song when it has played for longer than the limit", () => {
    expect(resolve({ type: "previous" }, playingFor(1, PREVIOUS_RESTART_AFTER_MS + 1_000), "item-2")).toMatchObject({
      kind: "update",
      queueItemId: "item-2",
      state: { track: { providerTrackId: "9bZkp7q19f0" }, status: "playing", positionMs: 0, revision: 5 },
    });
  });

  it("goes back when the song has played exactly the limit (the limit is not a restart)", () => {
    expect(resolve({ type: "previous" }, playingFor(1, PREVIOUS_RESTART_AFTER_MS), "item-2")).toMatchObject({ queueItemId: "item-1" });
  });

  it("restarts the first song instead of going nowhere", () => {
    expect(resolve({ type: "previous" }, playingFor(0, 800), "item-1")).toMatchObject({
      kind: "update",
      queueItemId: "item-1",
      state: { positionMs: 0, status: "playing", revision: 5 },
    });
  });

  it("restarts a paused song and keeps it paused", () => {
    expect(resolve({ type: "previous" }, playingFor(0, 40_000, "paused"), "item-1")).toMatchObject({
      kind: "update",
      state: { status: "paused", positionMs: 0 },
    });
  });

  it("does nothing when the song is already paused at the very start of the first song", () => {
    expect(resolve({ type: "previous" }, playingFor(0, 0, "paused"), "item-1")).toEqual({ kind: "noop" });
  });

  it("does nothing when nothing is loaded", () => {
    expect(resolve({ type: "previous" }, idle, null)).toEqual({ kind: "noop" });
  });

  it("restarts when the loaded song has left the queue (there is no earlier song to find)", () => {
    expect(resolve({ type: "previous" }, playingFor(1, 1_000), "removed-item")).toMatchObject({ kind: "update", state: { positionMs: 0 } });
  });
});

describe("resolveRoomCommand: advance (the song ended on its own)", () => {
  it("moves on to the following song", () => {
    expect(resolve({ type: "advance", itemId: "item-1" }, playingFor(0, 200_000), "item-1")).toMatchObject({
      kind: "update",
      queueItemId: "item-2",
      state: { status: "playing", positionMs: 0 },
    });
  });

  it("stops, paused and unloaded, at the end of the queue with repeat off", () => {
    expect(resolve({ type: "advance", itemId: "item-3" }, playingFor(2, 200_000), "item-3")).toMatchObject({
      kind: "update",
      queueItemId: null,
      state: { track: null, status: "paused" },
    });
  });

  it("starts the queue again from the top with repeat on the whole queue", () => {
    expect(resolve({ type: "advance", itemId: "item-3" }, playingFor(2, 200_000), "item-3", "all")).toMatchObject({
      kind: "update",
      queueItemId: "item-1",
      state: { status: "playing", positionMs: 0 },
      repeatMode: "all",
    });
  });

  it("plays the same song again with repeat on one song", () => {
    const result = resolve({ type: "advance", itemId: "item-2" }, playingFor(1, 200_000), "item-2", "one");
    expect(result).toMatchObject({
      kind: "update",
      queueItemId: "item-2",
      providerItemId: "9bZkp7q19f0",
      state: { status: "playing", positionMs: 0, anchorServerTimeMs: NOW, revision: 5 },
      repeatMode: "one",
    });
  });

  it("ignores a report about a song the room has already left, and a report with nothing loaded", () => {
    expect(resolve({ type: "advance", itemId: "item-1" }, playingFor(1, 1_000), "item-2")).toEqual({ kind: "noop" });
    expect(resolve({ type: "advance", itemId: "item-1" }, idle, null)).toEqual({ kind: "noop" });
  });

  it("loops one song forever without ever moving the queue, whatever the number of reports", () => {
    let state = playingFor(1, 200_000);
    let item: string | null = "item-2";
    for (let round = 0; round < 5; round += 1) {
      const result = resolve({ type: "advance", itemId: item! }, state, item, "one");
      if (result.kind !== "update") throw new Error("expected an update");
      expect(result.queueItemId).toBe("item-2");
      state = result.state;
      item = result.queueItemId;
    }
    expect(state.revision).toBe(9); // four plus five changes
  });
});

describe("resolveRoomCommand: next with repeat", () => {
  it("wraps to the first song at the end of the queue with repeat on the whole queue", () => {
    expect(resolve({ type: "next" }, playingFor(2, 1_000), "item-3", "all")).toMatchObject({ kind: "update", queueItemId: "item-1" });
  });

  it("still moves to the following song with repeat on one song (the host asked for it)", () => {
    expect(resolve({ type: "next" }, playingFor(0, 1_000), "item-1", "one")).toMatchObject({ kind: "update", queueItemId: "item-2" });
  });

  it("does nothing at the end of an empty queue, even with repeat on", () => {
    expect(resolve({ type: "next" }, idle, null, "all", [])).toEqual({ kind: "noop" });
  });
});

describe("resolveRoomCommand: repeat", () => {
  it("changes only the mode and keeps the shared timeline exact", () => {
    const result = resolve({ type: "repeat", mode: "all" }, playingFor(1, 30_000), "item-2", "off");
    expect(result).toMatchObject({
      kind: "update",
      queueItemId: "item-2",
      providerItemId: "9bZkp7q19f0",
      repeatMode: "all",
      // 30 s into the song, as of now, and still playing
      state: { status: "playing", positionMs: 30_000, anchorServerTimeMs: NOW, revision: 5 },
    });
  });

  it("works with nothing loaded", () => {
    expect(resolve({ type: "repeat", mode: "one" }, idle, null)).toMatchObject({
      kind: "update",
      queueItemId: null,
      providerItemId: null,
      repeatMode: "one",
      state: { revision: 1, track: null },
    });
  });

  it("does nothing when the mode is already that", () => {
    expect(resolve({ type: "repeat", mode: "all" }, playingFor(0, 1_000), "item-1", "all")).toEqual({ kind: "noop" });
  });
});

describe("every change of the shared state", () => {
  const commands: RoomCommand[] = [
    { type: "load", itemId: "item-2" },
    { type: "load", itemId: "item-1", autoplay: false },
    { type: "play" },
    { type: "pause" },
    { type: "seek", positionMs: 12_345 },
    { type: "next" },
    { type: "previous" },
    { type: "advance", itemId: "item-1" },
    { type: "advance", itemId: "item-2" },
    { type: "repeat", mode: "all" },
    { type: "repeat", mode: "one" },
    { type: "repeat", mode: "off" },
  ];

  it("raises the revision by exactly one, stamps the server time and the person, and never goes below zero", () => {
    for (const mode of ["off", "all", "one"] as const) {
      for (const state of [idle, playingFor(0, 500), playingFor(1, 90_000), playingFor(2, 2_000, "paused")]) {
        const current = state.track ? (QUEUE.find((item) => item.providerItemId === state.track!.providerTrackId)?.id ?? null) : null;
        for (const command of commands) {
          const result = resolve(command, state, current, mode);
          if (result.kind !== "update") continue;
          const label = `${command.type} in mode ${mode} from ${current ?? "nothing"}`;
          expect(result.state.revision, label).toBe(state.revision + 1);
          expect(result.state.anchorServerTimeMs, label).toBe(NOW);
          expect(result.state.updatedBy, label).toBe("host");
          expect(result.state.positionMs, label).toBeGreaterThanOrEqual(0);
          // the queue row and the provider id always travel together
          expect(result.queueItemId === null, label).toBe(result.providerItemId === null);
          expect(result.queueItemId === null, label).toBe(result.state.track === null);
        }
      }
    }
  });

  it("walks through a whole evening without losing track of the revision", () => {
    let state = idle;
    let item: string | null = null;
    let mode: RepeatMode = "off";
    const steps: RoomCommand[] = [
      { type: "next" }, // start song 1
      { type: "repeat", mode: "all" },
      { type: "advance", itemId: "item-1" }, // song 2
      { type: "advance", itemId: "item-2" }, // song 3
      { type: "advance", itemId: "item-3" }, // wraps to song 1
      { type: "previous" }, // song 1 has just started: back a song... there is none: restart
      { type: "repeat", mode: "one" },
      { type: "advance", itemId: "item-1" }, // same song again
      { type: "repeat", mode: "off" },
      { type: "advance", itemId: "item-1" }, // song 2
      { type: "pause" },
    ];
    let expectedRevision = state.revision;
    for (const step of steps) {
      const result = resolve(step, state, item, mode);
      if (result.kind !== "update") continue;
      expectedRevision += 1;
      expect(result.state.revision).toBe(expectedRevision);
      state = result.state;
      item = result.queueItemId;
      mode = result.repeatMode;
    }
    expect(item).toBe("item-2");
    expect(state.status).toBe("paused");
    expect(mode).toBe("off");
  });
});
