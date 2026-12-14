/**
 * What the screen-sharing database functions can answer, in words a person can
 * use. The functions raise short codes in the message (someone_is_presenting,
 * room_closed, ...); a missing function (migration 10 not run yet) is told apart
 * so only the Screen card says "not available yet" and nothing else is affected.
 */

export type ScreenFailureKind =
  | "not_set_up"
  | "someone_presenting"
  | "closed"
  | "not_member"
  | "not_signed_in"
  | "rate_limited"
  /** The share ended a moment ago. Normal; nothing to tell anyone. */
  | "nobody_presenting"
  | "network"
  | "other";

export interface ScreenFailure {
  readonly kind: ScreenFailureKind;
  readonly message: string;
  /** True when the failure is a normal race and should not be shown. */
  readonly benign: boolean;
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

export function describeScreenError(error: unknown): ScreenFailure {
  const { message, code } = textOf(error);

  if (code === "PGRST202" || code === "PGRST205" || code === "42883" || /could not find the (function|table)/i.test(message)) {
    return { kind: "not_set_up", benign: false, message: "Screen sharing is not available yet on this server." };
  }
  if (message.includes("someone_is_presenting") || code === "55006") {
    return { kind: "someone_presenting", benign: false, message: "Someone else is sharing right now. You can share as soon as they stop." };
  }
  if (message.includes("room_closed")) {
    return { kind: "closed", benign: false, message: "This room is closed, so screen sharing is off." };
  }
  if (message.includes("not_allowed")) {
    return { kind: "not_member", benign: false, message: "You need to be in this room to share or watch." };
  }
  if (message.includes("not_signed_in") || code === "PGRST301" || /jwt/i.test(message)) {
    return { kind: "not_signed_in", benign: false, message: "Your session has ended. Sign in again to use screen sharing." };
  }
  if (message.includes("too_many_signals")) {
    return { kind: "rate_limited", benign: false, message: "Too many connection attempts. Wait a minute and try again." };
  }
  if (message.includes("nobody_presenting")) {
    return { kind: "nobody_presenting", benign: true, message: "Nobody is sharing any more." };
  }
  if (/failed to fetch|networkerror|network request failed|load failed/i.test(message)) {
    return { kind: "network", benign: false, message: "You seem to be offline. Screen sharing will reconnect when you are back." };
  }
  return { kind: "other", benign: false, message: "Screen sharing hit a problem. Try again in a moment." };
}
