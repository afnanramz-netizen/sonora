/**
 * Clock estimation and "follow the host" planning for YouTube rooms.
 *
 * The room keeps one shared state: what is loaded, playing or paused, and a
 * position anchored to a SERVER time (src/lib/music/sync.ts). A member who has
 * chosen to follow compares their own player with that state and is given a
 * short list of steps to take. Everything here is pure: no clocks, no players,
 * no network. The browser code feeds it numbers and applies the steps.
 *
 * Rules that come from YouTube's policies (docs/MUSIC_SOURCES.md):
 *  - a player that is not visible must not play: it is paused instead;
 *  - only the member's own, visible, unmodified player is ever steered.
 */
import {
  DEFAULT_DRIFT_POLICY,
  computePositionMs,
  planDriftCorrection,
  type DriftPolicy,
  type SyncedPlaybackState,
} from "../sync";

/* ---- Clock offset -------------------------------------------------------- */

export interface ClockSample {
  /** This device's clock when the request was sent, in ms. */
  readonly clientSentMs: number;
  /** The server's clock, in ms, as it answered. */
  readonly serverMs: number;
  /** This device's clock when the answer arrived, in ms. */
  readonly clientReceivedMs: number;
}

export interface ClockEstimate {
  /** Add this to this device's clock to get server time. */
  readonly offsetMs: number;
  readonly roundTripMs: number;
}

/**
 * Picks the sample with the shortest round trip (the least delay to guess at)
 * and assumes the server answered halfway through it.
 */
export function estimateClockOffset(samples: readonly ClockSample[]): ClockEstimate | null {
  let best: ClockEstimate | null = null;
  for (const sample of samples) {
    const { clientSentMs, serverMs, clientReceivedMs } = sample;
    if (![clientSentMs, serverMs, clientReceivedMs].every(Number.isFinite)) continue;
    const roundTripMs = clientReceivedMs - clientSentMs;
    if (roundTripMs < 0) continue;
    if (best === null || roundTripMs < best.roundTripMs) {
      best = { offsetMs: serverMs - (clientSentMs + clientReceivedMs) / 2, roundTripMs };
    }
  }
  return best;
}

export function toServerTime(clientNowMs: number, offsetMs: number): number {
  return clientNowMs + offsetMs;
}

/* ---- Follow plan --------------------------------------------------------- */

export type PlayerStatus = "unstarted" | "playing" | "paused" | "buffering" | "ended";

export interface FollowPlayerSnapshot {
  /** The video the player has loaded, or null. */
  readonly loadedVideoId: string | null;
  readonly status: PlayerStatus;
  readonly positionMs: number;
  /** Length of the loaded video, once the player knows it. */
  readonly durationMs?: number;
}

export type FollowAction =
  | { readonly type: "load"; readonly videoId: string; readonly startMs: number; readonly autoplay: boolean }
  | { readonly type: "play" }
  | { readonly type: "pause" }
  | { readonly type: "seek"; readonly toMs: number };

/** How far a paused player may sit from the shared position before it is moved. */
const PAUSED_TOLERANCE_MS = 500;

const isRunning = (status: PlayerStatus) => status === "playing" || status === "buffering";

export function planFollow(input: {
  readonly state: SyncedPlaybackState;
  readonly serverNowMs: number;
  readonly player: FollowPlayerSnapshot;
  /** The player is on screen (page visible and at least half of the player showing). */
  readonly visible: boolean;
  readonly policy?: DriftPolicy;
}): FollowAction[] {
  const { state, serverNowMs, player, visible } = input;
  const policy = input.policy ?? DEFAULT_DRIFT_POLICY;

  // A hidden player must not play (YouTube forbids background playback).
  if (!visible) return isRunning(player.status) ? [{ type: "pause" }] : [];

  const track = state.track;
  if (track === null || track.providerId !== "youtube") {
    return isRunning(player.status) ? [{ type: "pause" }] : [];
  }

  const expectedMs = computePositionMs(state, serverNowMs, player.durationMs);

  if (player.loadedVideoId !== track.providerTrackId) {
    return [
      { type: "load", videoId: track.providerTrackId, startMs: expectedMs, autoplay: state.status === "playing" },
    ];
  }

  if (state.status === "paused") {
    const actions: FollowAction[] = [];
    if (isRunning(player.status)) actions.push({ type: "pause" });
    if (Math.abs(player.positionMs - expectedMs) > PAUSED_TOLERANCE_MS) {
      actions.push({ type: "seek", toMs: expectedMs });
    }
    return actions;
  }

  // The shared state is playing. If the video already ran to its end everywhere,
  // wait for the host to move on instead of restarting it.
  if (player.durationMs !== undefined && expectedMs >= player.durationMs) return [];

  if (player.status === "buffering") return [];

  if (player.status !== "playing") {
    const actions: FollowAction[] = [];
    if (Math.abs(player.positionMs - expectedMs) > policy.toleranceMs) {
      actions.push({ type: "seek", toMs: expectedMs });
    }
    actions.push({ type: "play" });
    return actions;
  }

  const correction = planDriftCorrection(expectedMs, player.positionMs, policy);
  // A small "nudge" would need a fractional playback speed, which YouTube does
  // not offer, so only a clear gap is corrected, by seeking.
  return correction.action === "seek" ? [{ type: "seek", toMs: correction.targetPositionMs }] : [];
}
