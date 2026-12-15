import { describe, expect, it } from "vitest";

import { deleteAccountFailure, reportFailure } from "@/lib/account/failures";
import { DELETION_CONSEQUENCES, deleteAccountFormSchema } from "@/lib/account/schemas";
import { REPORT_HINTS } from "@/features/reports/components/report-dialog";
import { REPORT_REASONS } from "@/lib/rooms/settings";
import { reportMessageSchema, reportPersonSchema } from "@/lib/validation/reports";

const UUID = "11111111-1111-4111-8111-111111111111";

describe("the delete-account form", () => {
  const good = { currentPassword: "correct horse", confirmUsername: "  alice_1  ", acknowledge: true };

  it("accepts a password, a username and the tick, and trims the username", () => {
    const result = deleteAccountFormSchema.safeParse(good);
    expect(result.success).toBe(true);
    expect(result.data?.confirmUsername).toBe("alice_1");
  });

  it("asks for all three: password, username and the tick", () => {
    for (const [change, field] of [
      [{ currentPassword: "" }, "currentPassword"],
      [{ confirmUsername: "   " }, "confirmUsername"],
      [{ acknowledge: false }, "acknowledge"],
    ] as const) {
      const result = deleteAccountFormSchema.safeParse({ ...good, ...change });
      expect(result.success).toBe(false);
      expect(result.error?.issues.map((issue) => issue.path[0])).toContain(field);
    }
  });

  it("refuses absurdly long values", () => {
    expect(deleteAccountFormSchema.safeParse({ ...good, currentPassword: "x".repeat(201) }).success).toBe(false);
    expect(deleteAccountFormSchema.safeParse({ ...good, confirmUsername: "x".repeat(61) }).success).toBe(false);
  });

  it("lists, before the person confirms, the consequences that matter most: rooms they host, direct conversations for both, files", () => {
    const text = DELETION_CONSEQUENCES.join(" ");
    expect(text).toMatch(/room you host/i);
    expect(text).toMatch(/for both of you/i);
    expect(text).toMatch(/files you uploaded/i);
    expect(text).toMatch(/message you wrote/i);
  });
});

describe("what a person reads when deleting fails", () => {
  it.each([
    [{ message: "confirmation_mismatch" }, "validation_failed", /not your username/],
    [{ message: "recent_sign_in_required" }, "unauthenticated", /sign in again/i],
    [{ message: "rate_limited", code: "54000" }, "rate_limited", /Nothing was deleted/],
    [{ code: "28000", message: "not_signed_in" }, "unauthenticated", /session has ended/],
    [{ code: "PGRST202" }, "unavailable", /not available yet/],
    [{ code: "XX000", message: "something else entirely" }, "internal", /could not be deleted/],
  ] as const)("%j is %s", (error, code, message) => {
    const failure = deleteAccountFailure(error);
    expect(failure.error.code).toBe(code);
    expect(failure.error.message).toMatch(message);
  });

  it("never repeats the database's own words back to the person", () => {
    expect(deleteAccountFailure({ message: 'duplicate key value violates unique constraint "secret_table_pkey"' }).error.message).not.toContain("secret_table");
    expect(reportFailure({ message: 'relation "secret_table" does not exist', code: "XX000" }, "person").error.message).not.toContain("secret_table");
  });
});

describe("what a person reads when a report fails", () => {
  it.each([
    ["already_reported", "conflict"],
    ["cannot_report_self", "validation_failed"],
    ["cannot_report_own_message", "validation_failed"],
    ["user_not_found", "not_found"],
    ["message_not_found", "not_found"],
    ["invalid_reason", "validation_failed"],
    ["invalid_details", "validation_failed"],
    ["rate_limited", "rate_limited"],
    ["not_signed_in", "unauthenticated"],
  ])("%s", (text, code) => {
    expect(reportFailure({ message: text }, "message").error.code).toBe(code);
  });

  it("names the right thing in 'already reported'", () => {
    expect(reportFailure({ message: "already_reported" }, "person").error.message).toContain("this person");
    expect(reportFailure({ message: "already_reported" }, "message").error.message).toContain("this message");
  });

  it("says 'not available yet' when the migration has not been run", () => {
    expect(reportFailure({ code: "PGRST202" }, "person").error.code).toBe("unavailable");
    expect(reportFailure({ message: "Could not find the function public.report_user" }, "person").error.code).toBe("unavailable");
  });
});

describe("report input", () => {
  it("accepts a reason from the same fixed list as room reports, and tidies the words", () => {
    const parsed = reportPersonSchema.parse({ userId: UUID, reason: "harassment", details: "   " });
    expect(parsed.details).toBeNull();
    expect(reportMessageSchema.parse({ messageId: UUID, reason: "spam", details: " buy now " }).details).toBe("buy now");
  });

  it("refuses an unknown reason, a bad id, too many words and control characters", () => {
    expect(reportPersonSchema.safeParse({ userId: UUID, reason: "nope" }).success).toBe(false);
    expect(reportPersonSchema.safeParse({ userId: "x", reason: "spam" }).success).toBe(false);
    expect(reportMessageSchema.safeParse({ messageId: UUID, reason: "spam", details: "y".repeat(501) }).success).toBe(false);
    expect(reportMessageSchema.safeParse({ messageId: UUID, reason: "spam", details: "bad\u0007" }).success).toBe(false);
  });
});

describe("the words under each reason", () => {
  it("are written for a person and for a message, never for 'the room'", () => {
    for (const subject of ["person", "message"] as const) {
      for (const reason of REPORT_REASONS) {
        const hint: string = REPORT_HINTS[subject][reason.value];
        expect(hint.length, `${subject} ${reason.value}`).toBeGreaterThan(10);
        expect(hint, `${subject} ${reason.value}`).not.toMatch(/\broom\b|music room/i);
      }
    }
  });
});
