/**
 * The numbers messaging runs on. The database enforces the same ones (migration
 * 11); these exist so the app can refuse early with a friendly message and so the
 * limits are written down in one place.
 */

/** Characters in one message. */
export const MESSAGE_MAX_LENGTH = 4000;
/** Files in one message. */
export const MESSAGE_MAX_FILES = 4;
/** Messages per page when scrolling back. */
export const PAGE_SIZE = 30;
/** Pinned messages per room. */
export const MAX_PINS = 10;

/** The Storage bucket's own ceiling. A configured limit can be lower, never higher. */
export const FILE_HARD_MAX_BYTES = 50 * 1024 * 1024;
/** Used when CHAT_MAX_UPLOAD_MB is not set. */
export const FILE_DEFAULT_MAX_MB = 25;

/** How often an open tab says "I am here" (online dots in private chats). */
export const PRESENCE_INTERVAL_MS = 45_000;
/** While a chat panel is visible, how often it renews "I am looking at this". */
export const VIEWING_INTERVAL_MS = 60_000;
/** How long after the last key press "is typing" stays on. */
export const TYPING_HOLD_MS = 4_000;
/** At most one "is typing" announcement per this long while keys keep coming. */
export const TYPING_REFRESH_MS = 2_500;
/** How long a signed link to a file lasts. */
export const FILE_LINK_SECONDS = 300;
/** Renew a signed link when this little time is left. */
export const FILE_LINK_MARGIN_MS = 30_000;
