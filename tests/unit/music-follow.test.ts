import { describe, expect, it } from "vitest";

import {
  estimateClockOffset,
  planFollow,
  toServerTime,
  type FollowPlayerSnapshot,
} from "@/lib/music/sources/follow";
import type { SyncedPlaybackState } from "@/lib/music/sync";

describe("estimateClockOffset", () => {
  it("returns null when there is nothing usable", () => {
    expect(estimateClockOffset([])).toBeNull();
    expect(estimateClockOffset([{ clientSentMs: 10, serverMs: 5, clientReceivedMs: 5 }])).toBeNull();
    expect(estimateClockOffset([{ clientSentMs: Number.NaN, serverMs: 5, clientReceivedMs: 9 }])).toBeNull();
  });

  it("assumes the server answered halfway through the round trip", () => {
    // Sent at 1000, got the answer at 1100, server said 5050 => offset 5050 - 1050 = 4000.
    const estimate = estimateClockOffset([{ clientSentMs: 1000, serverMs: 5050, clientReceivedMs: 1100 }]);
    expect(estimate).toEqual({ offsetMs: 4000, roundTripMs: 100 });
  });

  it("trusts the sample with the shortest round trip", () => {
    const estimate = estimateClockOffset([
      { clientSentMs: 0, serverMs: 5500, clientReceivedMs: 900 }, // slow, would guess a wrong offset
      { clientSentMs: 2000, serverMs: 7010, clientReceivedMs: 2020 }, // 20 ms round trip
      { clientSentMs: 4000, serverMs: 9100, clientReceivedMs: 4300 },
    ]);
    expect(estimate).toEqual({ offsetMs: 5000, roundTripMs: 20 });
  });

  it("converts device time to server time", () => {
    expect(toServerTime(2_000, 5_000)).toBe(7_000);
  });
});

const VIDEO = { providerId: "youtube", providerTrackId: "dQw4w9WgXcQ" } as const;
const OTHER = { providerId: "youtube", providerTrackId: "9bZkp7q19f0" } as const;

function state(overrides: Partial<SyncedPlaybackState> = {}): SyncedPlaybackState {
  return {
    revision: 3,
    track: VIDEO,
    status: "playing",
    positionMs: 10_000,
    anchorServerTimeMs: 1_000_000,
    updatedBy: "host",
    ...overrides,
  };
}

function player(overrides: Partial<FollowPlayerSnapshot> = {}): FollowPlayerSnapshot {
  return { loadedVideoId: VIDEO.providerTrackId, status: "playing", positionMs: 12_000, durationMs: 200_000, ...overrides };
}

const NOW = 1_002_000; // 2 s after the anchor, so the expected position is 12 000 ms

describe("planFollow: visibility", () => {
  it("pauses a player that is not visible", () => {
    expect(planFollow({ state: state(), serverNowMs: NOW, player: player(), visible: false })).toEqual([{ type: "pause" }]);
  });

  it("does nothing for a hidden player that is already stopped", () => {
    expect(
      planFollow({ state: state(), serverNowMs: NOW, player: player({ status: "paused" }), visible: false }),
    ).toEqual([]);
  });
});

describe("planFollow: nothing loaded", () => {
  it("pauses a running player when the room has no video", () => {
    expect(planFollow({ state: state({ track: null }), serverNowMs: NOW, player: player(), visible: true })).toEqual([
      { type: "pause" },
    ]);
  });

  it("ignores a track from another provider", () => {
    const foreign = { providerId: "spotify", providerTrackId: "x" } as const;
    expect(planFollow({ state: state({ track: foreign }), serverNowMs: NOW, player: player(), visible: true })).toEqual([
      { type: "pause" },
    ]);
  });
});

describe("planFollow: loading", () => {
  it("loads the room's video at the shared position and plays it when the room is playing", () => {
    const plan = planFollow({
      state: state({ track: OTHER }),
      serverNowMs: NOW,
      player: player(),
      visible: true,
    });
    expect(plan).toEqual([{ type: "load", videoId: OTHER.providerTrackId, startMs: 12_000, autoplay: true }]);
  });

  it("loads without autoplay when the room is paused", () => {
    const plan = planFollow({
      state: state({ track: OTHER, status: "paused", positionMs: 5_000 }),
      serverNowMs: NOW,
      player: player({ loadedVideoId: null, status: "unstarted", positionMs: 0 }),
      visible: true,
    });
    expect(plan).toEqual([{ type: "load", videoId: OTHER.providerTrackId, startMs: 5_000, autoplay: false }]);
  });
});

describe("planFollow: room paused", () => {
  const paused = state({ status: "paused", positionMs: 30_000 });

  it("pauses a running player and moves it to the shared position", () => {
    expect(planFollow({ state: paused, serverNowMs: NOW, player: player({ positionMs: 45_000 }), visible: true })).toEqual([
      { type: "pause" },
      { type: "seek", toMs: 30_000 },
    ]);
  });

  it("leaves an already paused player alone if it is close enough", () => {
    expect(
      planFollow({ state: paused, serverNowMs: NOW, player: player({ status: "paused", positionMs: 30_300 }), visible: true }),
    ).toEqual([]);
  });
});

describe("planFollow: room playing", () => {
  it("does nothing when in step", () => {
    expect(planFollow({ state: state(), serverNowMs: NOW, player: player({ positionMs: 12_100 }), visible: true })).toEqual([]);
  });

  it("ignores a small drift, because YouTube cannot nudge its speed finely", () => {
    expect(planFollow({ state: state(), serverNowMs: NOW, player: player({ positionMs: 12_600 }), visible: true })).toEqual([]);
  });

  it("seeks when more than a second out of step", () => {
    expect(planFollow({ state: state(), serverNowMs: NOW, player: player({ positionMs: 20_000 }), visible: true })).toEqual([
      { type: "seek", toMs: 12_000 },
    ]);
  });

  it("starts a player that is paused and moves it into place first when it is far off", () => {
    expect(
      planFollow({ state: state(), serverNowMs: NOW, player: player({ status: "paused", positionMs: 0 }), visible: true }),
    ).toEqual([{ type: "seek", toMs: 12_000 }, { type: "play" }]);
  });

  it("starts a paused player at once when it is already in the right place", () => {
    expect(
      planFollow({ state: state(), serverNowMs: NOW, player: player({ status: "paused", positionMs: 12_050 }), visible: true }),
    ).toEqual([{ type: "play" }]);
  });

  it("waits while the player is still buffering", () => {
    expect(planFollow({ state: state(), serverNowMs: NOW, player: player({ status: "buffering", positionMs: 0 }), visible: true })).toEqual([]);
  });

  it("does not restart a video that has already finished for everyone", () => {
    const late = state({ positionMs: 199_000 });
    expect(
      planFollow({ state: late, serverNowMs: 1_005_000, player: player({ status: "ended", positionMs: 200_000 }), visible: true }),
    ).toEqual([]);
  });
});
