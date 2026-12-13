import { describe, expect, it } from "vitest";

import { AUTH_MESSAGES, authMessage, classifyAuthError } from "@/lib/auth/errors";

describe("classifyAuthError", () => {
  it.each([
    [{ code: "invalid_credentials" }, "invalid_credentials"],
    [{ code: "email_not_confirmed" }, "email_not_confirmed"],
    [{ code: "over_email_send_rate_limit" }, "email_rate_limited"],
    [{ code: "over_request_rate_limit" }, "rate_limited"],
    [{ status: 429 }, "rate_limited"],
    [{ code: "email_address_not_authorized" }, "email_not_allowed"],
    [{ code: "email_address_invalid" }, "email_invalid"],
    [{ code: "weak_password" }, "weak_password"],
    [{ code: "same_password" }, "same_password"],
    [{ code: "otp_expired" }, "link_expired"],
    [{ code: "flow_state_not_found" }, "link_expired"],
    [{ code: "session_not_found" }, "unauthenticated"],
    [{ code: "signup_disabled" }, "signup_disabled"],
    [{ status: 503 }, "unavailable"],
    [{ name: "AuthRetryableFetchError" }, "unavailable"],
    [{ code: "something_new" }, "unknown"],
    [{}, "unknown"],
  ] as const)("%j -> %s", (error, kind) => {
    expect(classifyAuthError(error)).toBe(kind);
  });
});

describe("messages", () => {
  it("never reveals whether an account exists", () => {
    // 'No such user' and 'wrong password' must read the same.
    expect(authMessage({ code: "invalid_credentials" })).toBe(authMessage({ code: "user_not_found" }));
    expect(AUTH_MESSAGES.invalid_credentials).not.toMatch(/no account|not registered|does not exist|unknown user/i);
  });

  it("never echoes Supabase's raw text", () => {
    expect(authMessage({ code: "weird", message: "User already registered" })).not.toMatch(/already registered/i);
  });

  it("has a plain-language message for every kind", () => {
    for (const message of Object.values(AUTH_MESSAGES)) {
      expect(message.length).toBeGreaterThan(10);
      expect(message).not.toMatch(/jwt|gotrue|postgres|stack/i);
    }
  });
});
