/**
 * What the voice database functions can answer, in words a person can use. The
 * functions raise short codes in the message (voice_full, room_closed, ...); a
 * missing function (migration 9 not run yet) is told apart so only the voice
 * panel says "not available yet" and nothing else is affected.
 */

export type VoiceFailureKind =
  | "not_set_up"
  | "full"
  | "closed"
  | "not_member"
  | "not_signed_in"
  | "rate_limited"
  /** The other person left a moment ago. Normal; nothing to tell anyone. */
  | "peer_gone"
  | "network"
  | "other";

export interface VoiceFailure {
  readonly kind: VoiceFailureKind;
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

export function describeVoiceError(error: unknown): VoiceFailure {
  const { message, code } = textOf(error);

  // PostgREST: PGRST202 / PGRST205 / 404 mean the function or table is not there.
  if (code === "PGRST202" || code === "PGRST205" || code === "42883" || /could not find the (function|table)/i.test(message)) {
    return { kind: "not_set_up", benign: false, message: "Voice chat is not available yet on this server." };
  }
  if (message.includes("voice_full")) {
    return { kind: "full", benign: false, message: "Voice is full. Up to 8 people can talk at once." };
  }
  if (message.includes("room_closed")) {
    return { kind: "closed", benign: false, message: "This room is closed, so voice is off." };
  }
  if (message.includes("not_allowed")) {
    return { kind: "not_member", benign: false, message: "You need to be in this room to use voice." };
  }
  if (message.includes("not_signed_in") || code === "PGRST301" || /jwt/i.test(message)) {
    return { kind: "not_signed_in", benign: false, message: "Your session has ended. Sign in again to use voice." };
  }
  if (message.includes("too_many_signals")) {
    return { kind: "rate_limited", benign: false, message: "Too many connection attempts. Wait a minute and try again." };
  }
  if (message.includes("peer_not_in_voice") || message.includes("not_in_voice")) {
    return { kind: "peer_gone", benign: true, message: "That person is no longer in voice." };
  }
  if (/failed to fetch|networkerror|network request failed|load failed/i.test(message)) {
    return { kind: "network", benign: false, message: "You seem to be offline. Voice will reconnect when you are back." };
  }
  return { kind: "other", benign: false, message: "Voice chat hit a problem. Try again in a moment." };
}
