/**
 * Synchronized playback model.
 *
 * The room keeps ONE shared state (what is loaded, playing or paused, and
 * where). Every listener's device plays the audio itself and uses this state
 * to work out where it should be. Only these small state updates travel
 * between people, never audio.
 *
 * The state stores a position together with the SERVER time it was true at.
 * Anyone can then compute the live position from the server clock, without a
 * stream of "tick" messages. Clients estimate the server clock offset on
 * their side (documented in docs/TECHNICAL_ARCHITECTURE.md).
 *
 * All functions are pure: no clocks, no network, no storage.
 */
import type { EpochMs, TrackRef } from "./types";

export type PlaybackStatus = "playing" | "paused";

export interface SyncedPlaybackState {
  /** Goes up by one on every change. Receivers ignore anything older than what they hold. */
  readonly revision: number;
  readonly track: TrackRef | null;
  readonly status: PlaybackStatus;
  /** Position in the track, in ms, as of anchorServerTimeMs. */
  readonly positionMs: number;
  readonly anchorServerTimeMs: EpochMs;
  /** User who made the last change. */
  readonly updatedBy: string | null;
}

export type PlaybackCommand =
  | {
      readonly type: "load";
      readonly track: TrackRef;
      readonly startPositionMs?: number;
      readonly autoplay?: boolean;
    }
  | { readonly type: "play" }
  | { readonly type: "pause" }
  | { readonly type: "seek"; readonly positionMs: number };

export interface CommandContext {
  readonly serverNowMs: EpochMs;
  readonly actorId: string;
  /** Length of the loaded track, if known, so positions stay within it. */
  readonly trackDurationMs?: number;
}

export function createInitialPlaybackState(
  serverNowMs: EpochMs,
): SyncedPlaybackState {
  return {
    revision: 0,
    track: null,
    status: "paused",
    positionMs: 0,
    anchorServerTimeMs: serverNowMs,
    updatedBy: null,
  };
}

function clamp(value: number, max?: number): number {
  const upper = max === undefined ? Number.POSITIVE_INFINITY : Math.max(0, max);
  return Math.min(Math.max(0, value), upper);
}

/** Where the track should be right now, according to the shared state. */
export function computePositionMs(
  state: SyncedPlaybackState,
  serverNowMs: EpochMs,
  trackDurationMs?: number,
): number {
  const elapsed =
    state.status === "playing"
      ? Math.max(0, serverNowMs - state.anchorServerTimeMs)
      : 0;
  return clamp(state.positionMs + elapsed, trackDurationMs);
}

/**
 * Applies a command and returns the next state. A command that changes
 * nothing (pause while paused, play with no track) returns the SAME object,
 * so callers can skip broadcasting. Whether the actor is allowed to send the
 * command is decided before this (host / co-host rules), not here.
 */
export function applyPlaybackCommand(
  state: SyncedPlaybackState,
  command: PlaybackCommand,
  context: CommandContext,
): SyncedPlaybackState {
  const { serverNowMs, actorId, trackDurationMs } = context;
  const next = (changes: Partial<SyncedPlaybackState>): SyncedPlaybackState => ({
    ...state,
    ...changes,
    revision: state.revision + 1,
    anchorServerTimeMs: serverNowMs,
    updatedBy: actorId,
  });

  switch (command.type) {
    case "load":
      return next({
        track: command.track,
        status: command.autoplay === false ? "paused" : "playing",
        positionMs: clamp(command.startPositionMs ?? 0, trackDurationMs),
      });
    case "play":
      if (state.track === null || state.status === "playing") return state;
      return next({ status: "playing" });
    case "pause":
      if (state.status === "paused") return state;
      return next({
        status: "paused",
        positionMs: computePositionMs(state, serverNowMs, trackDurationMs),
      });
    case "seek":
      if (state.track === null) return state;
      return next({ positionMs: clamp(command.positionMs, trackDurationMs) });
  }
}

export interface DriftPolicy {
  /** Differences up to this are ignored. */
  readonly toleranceMs: number;
  /** Differences at or above this are fixed by jumping to the right spot. */
  readonly seekThresholdMs: number;
}

/** Starting values only. To be tuned against a real provider's latency. */
export const DEFAULT_DRIFT_POLICY: DriftPolicy = {
  toleranceMs: 150,
  seekThresholdMs: 1000,
};

export type DriftCorrection =
  | { readonly action: "none" }
  /** Small drift: speed up or slow down slightly if the player allows it. */
  | { readonly action: "nudge"; readonly driftMs: number }
  | { readonly action: "seek"; readonly targetPositionMs: number };

/**
 * Compares where this device is with where it should be.
 * Positive drift means the device is ahead.
 */
export function planDriftCorrection(
  expectedPositionMs: number,
  actualPositionMs: number,
  policy: DriftPolicy = DEFAULT_DRIFT_POLICY,
): DriftCorrection {
  const driftMs = actualPositionMs - expectedPositionMs;
  const size = Math.abs(driftMs);
  if (size <= policy.toleranceMs) return { action: "none" };
  if (size < policy.seekThresholdMs) return { action: "nudge", driftMs };
  return { action: "seek", targetPositionMs: Math.max(0, expectedPositionMs) };
}
