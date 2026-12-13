/**
 * Turns Supabase Auth errors into SONORA's own plain-language messages.
 *
 * Why not show Supabase's text directly: it is written for developers, it can
 * change between versions, and some messages would tell a stranger whether an
 * email address has an account ("User already registered"). Sign-in and
 * password-reset answers must be the same either way (docs/SECURITY_PLAN.md).
 */
export type AuthErrorKind =
  | "invalid_credentials"
  | "email_not_confirmed"
  | "rate_limited"
  | "email_rate_limited"
  | "email_not_allowed"
  | "email_invalid"
  | "weak_password"
  | "same_password"
  | "link_expired"
  | "signup_disabled"
  | "unauthenticated"
  | "unavailable"
  | "unknown";

/** The few fields of Supabase's AuthError that we look at. */
export interface AuthErrorLike {
  code?: string | undefined;
  status?: number | undefined;
  message?: string | undefined;
  name?: string | undefined;
}

export function classifyAuthError(error: AuthErrorLike): AuthErrorKind {
  const code = error.code ?? "";
  switch (code) {
    case "invalid_credentials":
    case "user_not_found":
      return "invalid_credentials";
    case "email_not_confirmed":
      return "email_not_confirmed";
    case "over_email_send_rate_limit":
      return "email_rate_limited";
    // Supabase's built-in email service only sends to members of the project's
    // own organisation; everyone else needs custom SMTP (docs/SUPABASE_SETUP.md).
    case "email_address_not_authorized":
      return "email_not_allowed";
    case "email_address_invalid":
      return "email_invalid";
    case "over_request_rate_limit":
    case "over_sms_send_rate_limit":
      return "rate_limited";
    case "weak_password":
      return "weak_password";
    case "same_password":
      return "same_password";
    case "otp_expired":
    case "flow_state_expired":
    case "flow_state_not_found":
    case "bad_code_verifier":
      return "link_expired";
    case "signup_disabled":
    case "email_provider_disabled":
      return "signup_disabled";
    case "session_not_found":
    case "session_expired":
    case "refresh_token_not_found":
    case "refresh_token_already_used":
    case "no_authorization":
    case "bad_jwt":
    case "user_banned":
      return "unauthenticated";
    default:
      break;
  }
  if (error.status === 429) return "rate_limited";
  if (error.status === 0 || (error.status !== undefined && error.status >= 500)) {
    return "unavailable";
  }
  // Network failures surface as AuthRetryableFetchError / AuthUnknownError with no code.
  if (error.name === "AuthRetryableFetchError") return "unavailable";
  return "unknown";
}

export const AUTH_MESSAGES: Record<AuthErrorKind, string> = {
  invalid_credentials: "That email and password do not match. Check them and try again.",
  email_not_confirmed: "Confirm your email address first. We can send the link again.",
  rate_limited: "Too many attempts. Wait a minute, then try again.",
  email_rate_limited: "We have sent a lot of emails recently. Wait a few minutes, then try again.",
  email_not_allowed:
    "SONORA cannot send email to that address yet. The site owner needs to finish setting up email sending.",
  email_invalid: "That email address cannot be used. Check it and try again.",
  weak_password: "That password is too easy to guess. Try a longer or less common one.",
  same_password: "Choose a password you are not using now.",
  link_expired: "That link has expired or was already used. Request a new one.",
  signup_disabled: "New accounts are not being accepted right now.",
  unauthenticated: "Your session has ended. Sign in again to continue.",
  unavailable: "SONORA could not reach the sign-in service. Try again in a moment.",
  unknown: "Something went wrong on our side. Try again in a moment.",
};

export function authMessage(error: AuthErrorLike): string {
  return AUTH_MESSAGES[classifyAuthError(error)];
}
