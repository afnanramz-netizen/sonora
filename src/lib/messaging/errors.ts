/**
 * What the messaging database functions can answer, in words a person can use.
 * The functions raise short codes in the message (not_allowed, rate_limited, ...);
 * a missing function (migration 11 not run yet) is told apart so only the chat
 * parts say "not available yet" and nothing else is affected.
 */

export type ChatFailureKind =
  | "not_set_up"
  | "not_allowed"
  | "not_friends"
  | "room_closed"
  | "rate_limited"
  | "too_long"
  | "empty"
  | "invalid_reply"
  | "invalid_attachment"
  | "too_many_attachments"
  | "file_type"
  | "file_too_large"
  | "too_many_pins"
  | "invalid_media"
  | "not_editable"
  | "not_found"
  | "not_signed_in"
  | "upload_failed"
  | "network"
  | "other";

export interface ChatFailure {
  readonly kind: ChatFailureKind;
  readonly message: string;
  /** True when trying again later could work (a person may be offered "Retry"). */
  readonly retryable: boolean;
}

function textOf(error: unknown): { message: string; code: string } {
  if (typeof error === "object" && error !== null) {
    const record = error as { message?: unknown; code?: unknown };
    return {
      message: typeof record.message === "string" ? record.message : "",
      code: typeof record.code === "string" ? record.code : "",
    };
  }
  return { message: typeof error === "string" ? error : "", code: "" };
}

const KNOWN: readonly { match: string; kind: ChatFailureKind; message: string; retryable: boolean }[] = [
  { match: "not_friends", kind: "not_friends", message: "You can only message friends.", retryable: false },
  { match: "not_allowed", kind: "not_allowed", message: "You don't have access to this chat.", retryable: false },
  { match: "room_closed", kind: "room_closed", message: "This room is closed.", retryable: false },
  { match: "rate_limited", kind: "rate_limited", message: "You're doing that too fast. Wait a moment and try again.", retryable: true },
  { match: "too_long", kind: "too_long", message: "That message is too long. The limit is 4,000 characters.", retryable: false },
  { match: "empty_message", kind: "empty", message: "Write something or attach a file first.", retryable: false },
  { match: "invalid_reply", kind: "invalid_reply", message: "The message you are replying to is no longer there.", retryable: false },
  { match: "invalid_attachment", kind: "invalid_attachment", message: "One of the files can't be sent. Remove it and attach it again.", retryable: false },
  { match: "too_many_attachments", kind: "too_many_attachments", message: "You can attach up to 4 files to one message.", retryable: false },
  { match: "file_type_not_allowed", kind: "file_type", message: "That kind of file can't be shared.", retryable: false },
  { match: "file_too_large", kind: "file_too_large", message: "That file is too large.", retryable: false },
  { match: "too_many_pending", kind: "rate_limited", message: "Too many uploads in progress. Wait for them to finish.", retryable: true },
  { match: "invalid_media", kind: "invalid_media", message: "That sticker or GIF can't be sent.", retryable: false },
  { match: "not_editable", kind: "not_editable", message: "Stickers and GIFs can't be edited.", retryable: false },
  { match: "too_many_pins", kind: "too_many_pins", message: "A room can have up to 10 pinned messages. Unpin one first.", retryable: false },
  { match: "not_found", kind: "not_found", message: "That message is no longer available.", retryable: false },
  { match: "invalid_emoji", kind: "other", message: "That reaction isn't available.", retryable: false },
  { match: "invalid_query", kind: "other", message: "Type at least 2 characters to search.", retryable: false },
  { match: "upload_missing", kind: "upload_failed", message: "The upload did not arrive. Try again.", retryable: true },
  { match: "upload_mismatch", kind: "upload_failed", message: "The file did not match what was approved. Try again.", retryable: true },
];

/** The code as a whole word: "not_allowed" must not match inside "file_type_not_allowed". */
function hasCode(message: string, code: string): boolean {
  return new RegExp(`(?:^|[^a-z0-9_])${code}(?:$|[^a-z0-9_])`).test(message);
}

/** An answer from one of SONORA's own chat routes that was not a success. Its message is already in plain words. */
export class ChatRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ChatRequestError";
  }
}

export function describeChatError(error: unknown): ChatFailure {
  if (error instanceof ChatRequestError) {
    const kind: ChatFailureKind =
      error.status === 401 ? "not_signed_in" : error.status === 403 ? "not_allowed" : error.status === 404 ? "not_found" : error.status === 429 ? "rate_limited" : error.status === 400 ? "invalid_attachment" : "other";
    return { kind, message: error.message, retryable: error.status === 429 || error.status >= 500 };
  }
  const { message, code } = textOf(error);

  // PostgREST: PGRST202 / PGRST205 / 42883 mean the function or table is not there.
  if (code === "PGRST202" || code === "PGRST205" || code === "42883" || /could not find the (function|table)/i.test(message)) {
    return { kind: "not_set_up", retryable: false, message: "Chat is not available yet on this server." };
  }
  if (hasCode(message, "not_signed_in") || code === "PGRST301" || /jwt/i.test(message)) {
    return { kind: "not_signed_in", retryable: false, message: "Your session has ended. Sign in again to chat." };
  }
  for (const entry of KNOWN) {
    if (hasCode(message, entry.match)) return { kind: entry.kind, message: entry.message, retryable: entry.retryable };
  }
  // The live channel could not be joined (a dropped connection, or the server refused it).
  if (/channel (timed out|channel_error|timed_out|closed)/i.test(message)) {
    return { kind: "network", retryable: true, message: "Live chat could not connect. Check your connection and try again." };
  }
  if (error instanceof TypeError || /fetch|network|failed to load|timed out|timeout|offline/i.test(message)) {
    return { kind: "network", retryable: true, message: "Couldn't reach SONORA. Check your connection and try again." };
  }
  return { kind: "other", retryable: true, message: "Something went wrong. Try again in a moment." };
}
