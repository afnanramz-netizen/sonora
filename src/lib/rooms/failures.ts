import { reportUnexpectedFailure } from "@/lib/observability/failure";
import { fail } from "@/lib/utils/result";
import type { ActionFailure } from "@/types/result";

export interface DatabaseError {
  code?: string;
  message?: string;
}

/**
 * Short codes the database functions raise, and the sentence a person reads for
 * each. The database says WHY with a code in the message; the browser never
 * sees the raw message, only these sentences. Order matters only where one code
 * contains another (none do).
 */
const KNOWN: readonly { code: string; kind: Parameters<typeof fail>[0]; message: string }[] = [
  { code: "room_not_found", kind: "not_found", message: "That room does not exist, or it is private." },
  { code: "room_closed", kind: "conflict", message: "That room is closed." },
  { code: "room_full", kind: "conflict", message: "That room is full." },
  { code: "capacity_below_members", kind: "conflict", message: "The limit cannot be lower than the number of people already in the room." },
  { code: "too_many_rooms", kind: "conflict", message: "You already host 10 rooms. Delete one to make another." },
  { code: "queue_full", kind: "conflict", message: "The queue is full (100 items). Remove one first." },
  { code: "item_not_found", kind: "not_found", message: "That song is no longer in the queue." },
  { code: "not_member", kind: "not_found", message: "That person is not in this room." },
  { code: "invalid_role", kind: "validation_failed", message: "That role cannot be given." },
  { code: "not_allowed", kind: "forbidden", message: "You are not allowed to do that in this room." },

  { code: "invite_not_found", kind: "not_found", message: "That invite is not valid. Ask for a new one." },
  { code: "invitation_not_found", kind: "not_found", message: "That invitation is no longer there. It may have been taken back or already answered." },
  { code: "already_member", kind: "conflict", message: "That person is already in the room." },
  { code: "already_invited", kind: "conflict", message: "That person already has an invitation to this room." },
  { code: "not_friends", kind: "forbidden", message: "You can only invite your friends. Share an invitation link with anyone else." },
  { code: "invalid_invitee", kind: "validation_failed", message: "You cannot invite that person." },
  { code: "too_many_invitations", kind: "conflict", message: "This room already has 50 invitations waiting. Take some back first." },

  { code: "link_not_found", kind: "not_found", message: "That invitation link is not valid. Ask for a new one." },
  { code: "link_revoked", kind: "conflict", message: "That invitation link was switched off. Ask for a new one." },
  { code: "link_expired", kind: "conflict", message: "That invitation link has expired. Ask for a new one." },
  { code: "link_used_up", kind: "conflict", message: "That invitation link has been used as many times as it allows. Ask for a new one." },
  { code: "links_disabled", kind: "forbidden", message: "Invitation links are switched off for this room." },
  { code: "invalid_link", kind: "validation_failed", message: "That invitation link setting is not allowed." },
  { code: "too_many_links", kind: "conflict", message: "This room already has 20 active links. Switch one off first." },

  { code: "user_not_found", kind: "not_found", message: "No one on SONORA has that username." },
  { code: "cannot_friend_self", kind: "validation_failed", message: "You cannot send a friend request to yourself." },
  { code: "already_friends", kind: "conflict", message: "You are already friends." },
  { code: "already_requested", kind: "conflict", message: "A friend request between you two is already waiting." },
  { code: "too_many_requests", kind: "conflict", message: "You have 50 friend requests waiting. Wait for answers or cancel some." },
  { code: "too_many_friends", kind: "conflict", message: "One of you has reached the limit of 200 friends." },
  { code: "request_not_found", kind: "not_found", message: "That friend request is no longer there." },
];

/** Turns a database refusal into a failure with a sentence a person can act on. */
export function roomFailure(error: DatabaseError, fallback: string): ActionFailure {
  const text = error.message ?? "";
  for (const known of KNOWN) {
    if (text.includes(known.code)) return fail(known.kind, known.message);
  }
  if (text.includes("not_signed_in")) return fail("unauthenticated", "Your session has ended. Sign in again to continue.");
  if (error.code === "42501") return fail("forbidden", "You are not allowed to do that in this room.");
  if (error.code === "23514" || error.code === "23503" || error.code === "22023") {
    return fail("validation_failed", "That is not allowed. Check what you entered.");
  }
  reportUnexpectedFailure("rooms", error, fallback);
  return fail("internal", fallback);
}
