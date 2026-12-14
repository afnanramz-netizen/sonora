/**
 * Numbers that must agree between the browser and the database
 * (supabase/migrations/20261214210000_screen_share.sql) are marked "database".
 * See docs/PHASE8_SCREEN_SHARING.md.
 */

/** How often the presenter says "I am still sharing". */
export const SCREEN_HEARTBEAT_MS = 5_000;
/** database: a share with no heartbeat for this long is dropped. Four beats of slack. */
export const SCREEN_STALE_AFTER_MS = 20_000;
/** database: signals one person may send per minute, per room. */
export const SCREEN_SIGNALS_PER_MINUTE = 600;
/** A safety re-read of who is presenting, in case a live announcement was missed. */
export const SCREEN_REFRESH_MS = 30_000;
/** While the server has no screen sharing yet, looking again is allowed at most this often. */
export const SCREEN_RECHECK_MIN_GAP_MS = 5_000;

/**
 * The most people who can watch one share at once. Peer to peer means the
 * presenter uploads one copy per viewer; beyond this a media server (an SFU) is
 * needed. Enforced by the presenter's own browser, because it is that upload that
 * is being protected.
 */
export const SCREEN_MAX_VIEWERS = 6;
/** The presenter's upload budget for the picture, shared between viewers. */
export const UPLINK_BUDGET_BPS = 6_000_000;
/** Even with six watching, a picture below this is not worth sending. */
export const MIN_VIEWER_BITRATE_BPS = 600_000;
/** One viewer on a good connection does not need more than this for sharp 1080p text. */
export const MAX_VIEWER_BITRATE_BPS = 3_000_000;

/** What is asked of the screen when capturing. */
export const CAPTURE_MAX_WIDTH = 1920;
export const CAPTURE_MAX_HEIGHT = 1080;
export const CAPTURE_MAX_FRAME_RATE = 30;

/** A viewer that has not seen the picture arrive after this long counts as failed and tries again. */
export const VIEWER_CONNECT_TIMEOUT_MS = 20_000;
