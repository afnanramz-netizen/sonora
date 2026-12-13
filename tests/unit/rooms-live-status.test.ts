import { describe, expect, it } from "vitest";

import {
  RECONNECT_GIVE_UP_MS,
  safetyNetIntervalMs,
  statusAfterChannelState,
  statusAfterGiveUp,
  type LiveStatus,
} from "@/features/live-rooms/hooks/live-status";

describe("the live connection status", () => {
  it("is live whenever the channel is joined, first time or after a drop", () => {
    expect(statusAfterChannelState("SUBSCRIBED", false, "connecting")).toBe("live");
    expect(statusAfterChannelState("SUBSCRIBED", true, "reconnecting")).toBe("live");
    expect(statusAfterChannelState("SUBSCRIBED", true, "polling")).toBe("live");
  });

  it("goes to polling when the very first connection fails", () => {
    for (const state of ["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"]) {
      expect(statusAfterChannelState(state, false, "connecting")).toBe("polling");
    }
  });

  it("says reconnecting when a connection that worked drops", () => {
    for (const state of ["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"]) {
      expect(statusAfterChannelState(state, true, "live")).toBe("reconnecting");
    }
  });

  it("ignores states it does not know", () => {
    expect(statusAfterChannelState("JOINING", true, "live")).toBe("live");
    expect(statusAfterChannelState("", false, "connecting")).toBe("connecting");
  });

  it("gives up on reconnecting after a while, and changes nothing else", () => {
    expect(RECONNECT_GIVE_UP_MS).toBeGreaterThan(0);
    expect(statusAfterGiveUp("reconnecting")).toBe("polling");
    const others: LiveStatus[] = ["live", "connecting", "polling"];
    for (const status of others) expect(statusAfterGiveUp(status)).toBe(status);
  });

  it("re-reads the room slowly only while live updates are arriving", () => {
    expect(safetyNetIntervalMs("live", 30_000, 3_000)).toBe(30_000);
    for (const status of ["connecting", "reconnecting", "polling"] as const) {
      expect(safetyNetIntervalMs(status, 30_000, 3_000)).toBe(3_000);
    }
  });
});
