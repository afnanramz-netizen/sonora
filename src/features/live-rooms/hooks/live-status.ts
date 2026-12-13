/**
 * What the page says about its live connection. Kept apart from the hook so the
 * rules can be tested without a browser.
 *
 *   connecting    joining the room's live channel for the first time
 *   live          updates arrive as they happen
 *   reconnecting  the channel dropped after working; the library is rejoining it
 *                 (the page re-reads the room every few seconds meanwhile)
 *   polling       the live channel is not available; the page re-reads the room
 *                 every few seconds instead
 */
export type LiveStatus = "connecting" | "live" | "reconnecting" | "polling";

/** How long a dropped connection is called "reconnecting" before the page says it is polling instead. */
export const RECONNECT_GIVE_UP_MS = 15_000;

/** The raw states Supabase's channel reports. */
export type ChannelState = "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED" | (string & {});

/**
 * The status after the channel reports a state.
 * `everLive` says whether this page had been live at least once before.
 * A first connection that fails goes straight to polling; one that worked and
 * dropped is "reconnecting" first.
 */
export function statusAfterChannelState(state: ChannelState, everLive: boolean, current: LiveStatus): LiveStatus {
  if (state === "SUBSCRIBED") return "live";
  if (state === "CHANNEL_ERROR" || state === "TIMED_OUT" || state === "CLOSED") {
    return everLive ? "reconnecting" : "polling";
  }
  return current;
}

/** After waiting too long, "reconnecting" becomes "polling"; anything else is unchanged. */
export function statusAfterGiveUp(current: LiveStatus): LiveStatus {
  return current === "reconnecting" ? "polling" : current;
}

/** How often the page re-reads the room on its own. Live updates make it rare; anything else makes it frequent. */
export function safetyNetIntervalMs(status: LiveStatus, liveMs: number, pollingMs: number): number {
  return status === "live" ? liveMs : pollingMs;
}
