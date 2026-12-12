import { describe, expect, it } from "vitest";
import { z } from "zod";

import { cn } from "@/lib/utils/cn";
import { fail, httpStatusFor, ok } from "@/lib/utils/result";
import {
  displayNameSchema,
  usernameSchema,
  uuidSchema,
} from "@/lib/validation/common";
import { parseInput, toFieldErrors } from "@/lib/validation/parse";
import type { ErrorCode } from "@/types/result";

describe("uuidSchema", () => {
  it("accepts a UUID and rejects other text", () => {
    expect(uuidSchema.safeParse("3f2b8c1e-6d4a-4b9e-8a57-2c1d9e0f7a12").success).toBe(true);
    expect(uuidSchema.safeParse("not-a-uuid").success).toBe(false);
    expect(uuidSchema.safeParse("").success).toBe(false);
  });
});

describe("usernameSchema", () => {
  it("trims and lower-cases", () => {
    expect(usernameSchema.parse("  Alice_01 ")).toBe("alice_01");
  });

  it.each(["ab", "a".repeat(25), "has space", "emoji🙂", "dash-name", ""])(
    "rejects %j",
    (value) => {
      expect(usernameSchema.safeParse(value).success).toBe(false);
    },
  );

  it("accepts the length limits", () => {
    expect(usernameSchema.safeParse("abc").success).toBe(true);
    expect(usernameSchema.safeParse("a".repeat(24)).success).toBe(true);
  });
});

describe("displayNameSchema", () => {
  it("trims whitespace and allows ordinary international text", () => {
    expect(displayNameSchema.parse("  Afnan Ramz  ")).toBe("Afnan Ramz");
    expect(displayNameSchema.parse("Zoë 🎧")).toBe("Zoë 🎧");
  });

  it("rejects empty, too long and control characters", () => {
    expect(displayNameSchema.safeParse("   ").success).toBe(false);
    expect(displayNameSchema.safeParse("a".repeat(41)).success).toBe(false);
    expect(displayNameSchema.safeParse("line\nbreak").success).toBe(false);
    expect(displayNameSchema.safeParse("nul\u0000byte").success).toBe(false);
  });
});

describe("parseInput", () => {
  const schema = z.object({
    username: usernameSchema,
    profile: z.object({ displayName: displayNameSchema }),
  });

  it("returns the parsed data on success", () => {
    const result = parseInput(schema, {
      username: "Sam_1",
      profile: { displayName: "Sam" },
    });
    expect(result).toEqual({
      ok: true,
      data: { username: "sam_1", profile: { displayName: "Sam" } },
    });
  });

  it("returns field errors instead of throwing", () => {
    const result = parseInput(schema, {
      username: "x",
      profile: { displayName: "" },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("validation_failed");
    expect(Object.keys(result.error.fieldErrors ?? {}).sort()).toEqual([
      "profile.displayName",
      "username",
    ]);
  });

  it("handles input that is not even an object", () => {
    const result = parseInput(schema, null);
    expect(result.ok).toBe(false);
  });
});

describe("toFieldErrors", () => {
  it("uses _form for errors that belong to no single field", () => {
    const parsed = z.string().safeParse(42);
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    expect(Object.keys(toFieldErrors(parsed.error))).toEqual(["_form"]);
  });
});

describe("ok / fail / httpStatusFor", () => {
  it("builds results", () => {
    expect(ok(5)).toEqual({ ok: true, data: 5 });
    expect(ok()).toEqual({ ok: true, data: undefined });
    expect(fail("not_found", "Missing")).toEqual({
      ok: false,
      error: { code: "not_found", message: "Missing" },
    });
  });

  it("maps every error code to a distinct, sensible HTTP status", () => {
    const codes: ErrorCode[] = [
      "validation_failed",
      "unauthenticated",
      "forbidden",
      "not_found",
      "conflict",
      "rate_limited",
      "unavailable",
      "internal",
    ];
    const statuses = codes.map(httpStatusFor);
    expect(statuses).toEqual([400, 401, 403, 404, 409, 429, 503, 500]);
    expect(new Set(statuses).size).toBe(codes.length);
  });
});

describe("cn", () => {
  it("joins class names and skips empty values", () => {
    expect(cn("a", false, null, undefined, "b")).toBe("a b");
    expect(cn()).toBe("");
  });
});
