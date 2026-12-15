import { roomFailure, type DatabaseError } from "@/lib/rooms/failures";
import { fail } from "@/lib/utils/result";
import type { ActionFailure } from "@/types/result";

/**
 * The short codes the social functions raise, and the sentence a person reads for
 * each. Friend-request codes are handled by roomFailure (the same sentences as on
 * the Friends page).
 */
const KNOWN: readonly { code: string; kind: Parameters<typeof fail>[0]; message: string }[] = [
  { code: "follow_not_allowed", kind: "forbidden", message: "This person's profile is not open to followers." },
  { code: "cannot_follow_self", kind: "validation_failed", message: "You cannot follow yourself." },
  { code: "cannot_block_self", kind: "validation_failed", message: "You cannot block yourself." },
  { code: "too_many_follows", kind: "conflict", message: "You already follow 500 people. Unfollow someone first." },
  { code: "too_many_blocks", kind: "conflict", message: "You have blocked 200 people. Unblock someone first." },
  { code: "invalid_privacy", kind: "validation_failed", message: "That privacy choice is not allowed." },
  { code: "invalid_kind", kind: "validation_failed", message: "That list does not exist." },
  { code: "user_not_found", kind: "not_found", message: "That person could not be found." },
  { code: "event_not_found", kind: "not_found", message: "That item is no longer there." },
  { code: "invalid_filter", kind: "validation_failed", message: "That view of the feed does not exist." },
  { code: "invalid_cursor", kind: "validation_failed", message: "That page of the feed does not exist." },
  { code: "invalid_emoji", kind: "validation_failed", message: "That reaction is not available." },
  { code: "room_not_found", kind: "not_found", message: "That room could not be found." },
  { code: "already_reported", kind: "conflict", message: "You have already reported this room. Thank you: it is waiting to be looked at." },
  { code: "cannot_report_own_room", kind: "validation_failed", message: "You cannot report your own room." },
  { code: "invalid_reason", kind: "validation_failed", message: "Choose why you are reporting this room." },
  { code: "invalid_details", kind: "validation_failed", message: "Those words could not be sent. Use plain text of 500 characters or fewer." },
  { code: "not_allowed", kind: "forbidden", message: "Only the host and moderators can see the reports." },
];

/** True when the database answered "that function does not exist": the migration has not been run on this server. */
export function isNotSetUp(error: DatabaseError | null | undefined): boolean {
  if (!error) return false;
  const text = error.message ?? "";
  return error.code === "PGRST202" || error.code === "42883" || error.code === "42P01" || error.code === "42703" || text.includes("Could not find the function");
}

export function socialFailure(error: DatabaseError, fallback: string): ActionFailure {
  if (isNotSetUp(error)) return fail("unavailable", "This is not available yet on this server.");
  const text = error.message ?? "";
  for (const known of KNOWN) {
    if (text.includes(known.code)) return fail(known.kind, known.message);
  }
  if (text.includes("rate_limited") || error.code === "54000") {
    return fail("rate_limited", "You are doing that very fast. Wait a little and try again.");
  }
  return roomFailure(error, fallback);
}
