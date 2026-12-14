import { MAX_VIEWER_BITRATE_BPS, MIN_VIEWER_BITRATE_BPS, SCREEN_MAX_VIEWERS, UPLINK_BUDGET_BPS, CAPTURE_MAX_FRAME_RATE } from "./constants";

/**
 * How much of the presenter's upload each viewer's picture may use. The budget is
 * shared, so more viewers means a lighter picture for each, down to a floor below
 * which a shared screen is not worth sending. One viewer is capped too: sharp
 * 1080p text needs far less than a whole fast connection.
 */
export function viewerBitrate(viewerCount: number): number {
  const count = Number.isFinite(viewerCount) ? Math.max(1, Math.floor(viewerCount)) : 1;
  const share = Math.floor(UPLINK_BUDGET_BPS / count);
  return Math.min(MAX_VIEWER_BITRATE_BPS, Math.max(MIN_VIEWER_BITRATE_BPS, share));
}

/** What a sender is asked to do for each viewer. */
export function encodingFor(viewerCount: number): { maxBitrate: number; maxFramerate: number } {
  return { maxBitrate: viewerBitrate(viewerCount), maxFramerate: CAPTURE_MAX_FRAME_RATE };
}

/** Whether the presenter has room for one more viewer. */
export function canAcceptViewer(currentViewers: number): boolean {
  return currentViewers < SCREEN_MAX_VIEWERS;
}

/** The most the presenter ever uploads for the picture, in bits per second. */
export function worstCaseUpload(): number {
  return viewerBitrate(SCREEN_MAX_VIEWERS) * SCREEN_MAX_VIEWERS;
}
