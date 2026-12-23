import type { AppError, ErrorCode } from "@/types/result";

/** What the database says when it refuses, in words a person can act on. The database's own text is never shown. */
const KNOWN: Record<string, { code: ErrorCode; message: string }> = {
  not_allowed: { code: "forbidden", message: "Your role does not include this." },
  not_signed_in: { code: "unauthenticated", message: "You are signed out. Sign in again." },
  not_allowed_on_target: { code: "forbidden", message: "You cannot do this to someone of the same or a higher rank." },
  own_account: { code: "forbidden", message: "You cannot do this to your own account." },
  last_super_admin: { code: "conflict", message: "That would leave SONORA without an active super admin." },
  invalid_text: { code: "validation_failed", message: "Check the text: it is too short, too long, or has characters that are not allowed." },
  invalid_days: { code: "validation_failed", message: "Choose how long the suspension lasts." },
  invalid_category: { code: "validation_failed", message: "Choose a warning category." },
  invalid_role: { code: "validation_failed", message: "That is not a role." },
  invalid_filter: { code: "validation_failed", message: "One of the filters is not valid." },
  not_found: { code: "not_found", message: "That person or note no longer exists." },
  not_restricted: { code: "conflict", message: "That account is not suspended or deactivated." },
  already_deactivated: { code: "conflict", message: "That account is already deactivated. Reactivate it first." },
  target_restricted: { code: "conflict", message: "A suspended or deactivated account cannot be given a role. Restore it first." },
  no_change: { code: "conflict", message: "Nothing to change: that is already the case." },
};

export function friendlyDbError(error: { message?: string; code?: string } | null | undefined): AppError {
  const known = error?.message ? KNOWN[error.message.trim()] : undefined;
  if (known) return { ...known };
  if (error?.code === "PGRST202") return { code: "unavailable", message: "The database is missing a part this needs: the latest migration (26) has not been run yet." };
  if (error?.code === "42501") return { code: "forbidden", message: "Your role does not include this." };
  return { code: "unavailable", message: "The database did not answer. Try again in a moment." };
}
