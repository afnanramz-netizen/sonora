import { describe, expect, it } from "vitest";

import { PLAYER_STARTUP_GRACE_MS, playerErrorDelayMs, spotifyPlayerErrorMessage } from "@/features/live-rooms/spotify-sdk";

describe("playerErrorDelayMs", () => {
  it("holds back a sign-in complaint while the player is still starting", () => {
    expect(playerErrorDelayMs("authentication_error", 0)).toBe(PLAYER_STARTUP_GRACE_MS);
    expect(playerErrorDelayMs("authentication_error", 3000)).toBe(PLAYER_STARTUP_GRACE_MS - 3000);
  });

  it("shows a sign-in complaint at once once the start-up window is over", () => {
    expect(playerErrorDelayMs("authentication_error", PLAYER_STARTUP_GRACE_MS)).toBe(0);
    expect(playerErrorDelayMs("authentication_error", PLAYER_STARTUP_GRACE_MS * 3)).toBe(0);
  });

  it("never holds back the errors that really mean the player cannot work", () => {
    for (const kind of ["initialization_error", "account_error", "playback_error"] as const) {
      expect(playerErrorDelayMs(kind, 0)).toBe(0);
    }
  });

  it("treats a clock that went backwards as the start of the window, not a longer wait", () => {
    expect(playerErrorDelayMs("authentication_error", -5000)).toBe(PLAYER_STARTUP_GRACE_MS);
  });

  it("still has a plain message for every error", () => {
    for (const kind of ["initialization_error", "authentication_error", "account_error", "playback_error"] as const) {
      expect(spotifyPlayerErrorMessage(kind).length).toBeGreaterThan(20);
    }
  });
});
