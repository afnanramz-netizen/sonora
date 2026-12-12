import { describe, expect, it } from "vitest";

import {
  applyPlaybackCommand,
  computePositionMs,
  createInitialPlaybackState,
  DEFAULT_DRIFT_POLICY,
  planDriftCorrection,
  type CommandContext,
  type SyncedPlaybackState,
} from "@/lib/music/sync";
import type { TrackRef } from "@/lib/music/types";

const T0 = 1_000_000;
const TRACK: TrackRef = { providerId: "test-provider", providerTrackId: "t1" };
const OTHER_TRACK: TrackRef = { providerId: "test-provider", providerTrackId: "t2" };
const DURATION = 200_000;

function at(serverNowMs: number, actorId = "host-1"): CommandContext {
  return { serverNowMs, actorId, trackDurationMs: DURATION };
}

function playingFromStart(): SyncedPlaybackState {
  return applyPlaybackCommand(
    createInitialPlaybackState(T0),
    { type: "load", track: TRACK },
    at(T0),
  );
}

describe("computePositionMs", () => {
  it("stays put while paused, however much time passes", () => {
    const paused: SyncedPlaybackState = { ...createInitialPlaybackState(T0), positionMs: 5_000 };
    expect(computePositionMs(paused, T0 + 60_000)).toBe(5_000);
  });

  it("moves with the server clock while playing", () => {
    expect(computePositionMs(playingFromStart(), T0 + 12_345)).toBe(12_345);
  });

  it("never goes negative if a clock reading is slightly behind the anchor", () => {
    expect(computePositionMs(playingFromStart(), T0 - 500)).toBe(0);
  });

  it("never runs past the end of the track", () => {
    expect(computePositionMs(playingFromStart(), T0 + 999_999, DURATION)).toBe(DURATION);
  });

  it("gives every listener the same answer for the same state and clock", () => {
    const state = playingFromStart();
    expect(computePositionMs(state, T0 + 4_000)).toBe(computePositionMs({ ...state }, T0 + 4_000));
  });
});

describe("applyPlaybackCommand", () => {
  it("starts with nothing loaded and paused", () => {
    expect(createInitialPlaybackState(T0)).toMatchObject({
      revision: 0,
      track: null,
      status: "paused",
      positionMs: 0,
      updatedBy: null,
    });
  });

  it("loads a track and plays it by default", () => {
    expect(playingFromStart()).toMatchObject({
      revision: 1,
      track: TRACK,
      status: "playing",
      positionMs: 0,
      anchorServerTimeMs: T0,
      updatedBy: "host-1",
    });
  });

  it("can load a track paused, from a chosen position", () => {
    const state = applyPlaybackCommand(
      createInitialPlaybackState(T0),
      { type: "load", track: TRACK, startPositionMs: 30_000, autoplay: false },
      at(T0),
    );
    expect(state).toMatchObject({ status: "paused", positionMs: 30_000 });
  });

  it("loading another track resets the position", () => {
    const playing = playingFromStart();
    const next = applyPlaybackCommand(playing, { type: "load", track: OTHER_TRACK }, at(T0 + 50_000));
    expect(next).toMatchObject({ track: OTHER_TRACK, positionMs: 0, revision: 2 });
  });

  it("pausing records where the track had got to", () => {
    const paused = applyPlaybackCommand(playingFromStart(), { type: "pause" }, at(T0 + 20_000, "co-1"));
    expect(paused).toMatchObject({
      status: "paused",
      positionMs: 20_000,
      anchorServerTimeMs: T0 + 20_000,
      updatedBy: "co-1",
      revision: 2,
    });
  });

  it("resuming continues from the paused position, not from where the clock says", () => {
    const paused = applyPlaybackCommand(playingFromStart(), { type: "pause" }, at(T0 + 20_000));
    const resumed = applyPlaybackCommand(paused, { type: "play" }, at(T0 + 90_000));
    expect(resumed).toMatchObject({ status: "playing", positionMs: 20_000 });
    expect(computePositionMs(resumed, T0 + 95_000)).toBe(25_000);
  });

  it("seeks, keeping the play/pause status", () => {
    const seeked = applyPlaybackCommand(playingFromStart(), { type: "seek", positionMs: 60_000 }, at(T0 + 10_000));
    expect(seeked).toMatchObject({ status: "playing", positionMs: 60_000 });
    expect(computePositionMs(seeked, T0 + 15_000)).toBe(65_000);
  });

  it("keeps seeks inside the track", () => {
    const state = playingFromStart();
    expect(applyPlaybackCommand(state, { type: "seek", positionMs: 9_999_999 }, at(T0)).positionMs).toBe(DURATION);
    expect(applyPlaybackCommand(state, { type: "seek", positionMs: -50 }, at(T0)).positionMs).toBe(0);
  });

  it("returns the very same state when a command changes nothing", () => {
    const initial = createInitialPlaybackState(T0);
    expect(applyPlaybackCommand(initial, { type: "play" }, at(T0))).toBe(initial);
    expect(applyPlaybackCommand(initial, { type: "seek", positionMs: 5 }, at(T0))).toBe(initial);
    expect(applyPlaybackCommand(initial, { type: "pause" }, at(T0))).toBe(initial);
    const playing = playingFromStart();
    expect(applyPlaybackCommand(playing, { type: "play" }, at(T0 + 1))).toBe(playing);
  });

  it("does not modify the state it was given", () => {
    const before = playingFromStart();
    const snapshot = { ...before };
    applyPlaybackCommand(before, { type: "pause" }, at(T0 + 1_000));
    expect(before).toEqual(snapshot);
  });

  it("increases the revision on every real change", () => {
    let state = createInitialPlaybackState(T0);
    const revisions: number[] = [];
    for (const command of [
      { type: "load", track: TRACK },
      { type: "pause" },
      { type: "play" },
      { type: "seek", positionMs: 1_000 },
    ] as const) {
      state = applyPlaybackCommand(state, command, at(T0 + revisions.length * 1_000));
      revisions.push(state.revision);
    }
    expect(revisions).toEqual([1, 2, 3, 4]);
  });
});

describe("planDriftCorrection", () => {
  const { toleranceMs, seekThresholdMs } = DEFAULT_DRIFT_POLICY;

  it("ignores small differences", () => {
    expect(planDriftCorrection(10_000, 10_000)).toEqual({ action: "none" });
    expect(planDriftCorrection(10_000, 10_000 + toleranceMs)).toEqual({ action: "none" });
    expect(planDriftCorrection(10_000, 10_000 - toleranceMs)).toEqual({ action: "none" });
  });

  it("nudges for medium drift, with the sign showing who is ahead", () => {
    expect(planDriftCorrection(10_000, 10_400)).toEqual({ action: "nudge", driftMs: 400 });
    expect(planDriftCorrection(10_000, 9_600)).toEqual({ action: "nudge", driftMs: -400 });
  });

  it("seeks to the expected position for large drift", () => {
    expect(planDriftCorrection(10_000, 10_000 + seekThresholdMs)).toEqual({
      action: "seek",
      targetPositionMs: 10_000,
    });
    expect(planDriftCorrection(10_000, 2_000)).toEqual({ action: "seek", targetPositionMs: 10_000 });
  });

  it("accepts a custom policy", () => {
    expect(planDriftCorrection(0, 80, { toleranceMs: 50, seekThresholdMs: 100 })).toEqual({
      action: "nudge",
      driftMs: 80,
    });
  });
});
