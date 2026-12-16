import { fail } from "@/lib/utils/result";
import type { ActionFailure } from "@/types/result";

type DatabaseError = { code?: string; message?: string } | null | undefined;

const missingFunction = (error: NonNullable<DatabaseError>) =>
  error.code === "PGRST202" || error.code === "42883" || error.code === "42P01" || (error.message ?? "").includes("Could not find the function");

/** What a person reads when deleting the account fails at the database step. Nothing here ever names a value. */
export function deleteAccountFailure(error: NonNullable<DatabaseError>): ActionFailure {
  const text = error.message ?? "";
  if (missingFunction(error)) return fail("unavailable", "Deleting an account is not available yet on this server.");
  if (text.includes("confirmation_mismatch")) return fail("validation_failed", "That is not your username.", { confirmUsername: ["That is not your username."] });
  if (text.includes("recent_sign_in_required")) return fail("unauthenticated", "For safety, sign in again and delete your account right away. Nothing was deleted.");
  if (text.includes("rate_limited") || error.code === "54000") return fail("rate_limited", "Too many tries. Wait a little and try again. Nothing was deleted.");
  if (text.includes("not_signed_in") || error.code === "28000") return fail("unauthenticated", "Your session has ended. Sign in again to continue.");
  return fail("internal", "Your account could not be deleted. Nothing was changed that cannot be repeated; try again, or write to support.");
}

/** What a person reads when a report about a person or a message fails. */
export function reportFailure(error: NonNullable<DatabaseError>, subject: "person" | "message"): ActionFailure {
  const text = error.message ?? "";
  if (missingFunction(error)) return fail("unavailable", "Reporting is not available yet on this server.");
  if (text.includes("already_reported")) return fail("conflict", `You have already reported this ${subject}. Thank you: it is waiting to be looked at.`);
  if (text.includes("cannot_report_self")) return fail("validation_failed", "You cannot report yourself.");
  if (text.includes("cannot_report_own_message")) return fail("validation_failed", "You cannot report your own message.");
  if (text.includes("user_not_found")) return fail("not_found", "That person could not be found.");
  if (text.includes("message_not_found")) return fail("not_found", "That message is no longer available.");
  if (text.includes("invalid_reason")) return fail("validation_failed", "Choose why you are reporting.");
  if (text.includes("invalid_details")) return fail("validation_failed", "Those words could not be sent. Use plain text of 500 characters or fewer.");
  if (text.includes("rate_limited") || error.code === "54000") return fail("rate_limited", "You are reporting very fast. Wait a little and try again.");
  if (text.includes("not_signed_in") || error.code === "28000") return fail("unauthenticated", "Your session has ended. Sign in again to continue.");
  return fail("internal", "Your report could not be sent. Try again in a moment.");
}
