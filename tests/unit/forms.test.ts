import { describe, expect, it } from "vitest";

import {
  addFriendFormSchema,
  createRoomFormSchema,
  editProfileFormSchema,
  firstErrors,
  loginFormSchema,
  signupFormSchema,
} from "@/lib/validation/forms";
import { parseInput } from "@/lib/validation/parse";

const validSignup = {
  name: "Alex Rivera",
  email: "alex@example.com",
  password: "longenough1",
  confirmPassword: "longenough1",
  acceptTerms: true,
};

describe("loginFormSchema", () => {
  it("accepts a normal sign-in and trims the email", () => {
    const result = loginFormSchema.parse({ email: "  a@example.com ", password: "x", remember: false });
    expect(result.email).toBe("a@example.com");
  });

  it("asks for what is missing, in plain words", () => {
    const result = parseInput(loginFormSchema, { email: "", password: "", remember: false });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const errors = firstErrors(result.error.fieldErrors);
      expect(errors.email).toBe("Enter your email address.");
      expect(errors.password).toBe("Enter your password.");
    }
  });

  it("rejects an invalid email", () => {
    expect(loginFormSchema.safeParse({ email: "nope", password: "x", remember: false }).success).toBe(false);
  });
});

describe("signupFormSchema", () => {
  it("accepts a complete form", () => {
    expect(signupFormSchema.safeParse(validSignup).success).toBe(true);
  });

  it("needs 8+ characters, matching passwords and accepted terms", () => {
    const short = parseInput(signupFormSchema, { ...validSignup, password: "short", confirmPassword: "short" });
    expect(short.ok).toBe(false);

    const mismatch = parseInput(signupFormSchema, { ...validSignup, confirmPassword: "different1" });
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) expect(firstErrors(mismatch.error.fieldErrors).confirmPassword).toBe("The passwords do not match.");

    const terms = parseInput(signupFormSchema, { ...validSignup, acceptTerms: false });
    expect(terms.ok).toBe(false);
    if (!terms.ok) expect(firstErrors(terms.error.fieldErrors).acceptTerms).toBe("Accept the terms to continue.");
  });

  it("caps password length", () => {
    const long = "a".repeat(129);
    expect(signupFormSchema.safeParse({ ...validSignup, password: long, confirmPassword: long }).success).toBe(false);
  });
});

describe("createRoomFormSchema", () => {
  it("accepts a good room and trims the name", () => {
    expect(createRoomFormSchema.parse({ name: "  Friday wind-down ", category: "Chill", isPrivate: false }).name).toBe("Friday wind-down");
  });

  it("rejects short or long names and unknown categories", () => {
    expect(createRoomFormSchema.safeParse({ name: "ab", category: "Chill", isPrivate: false }).success).toBe(false);
    expect(createRoomFormSchema.safeParse({ name: "x".repeat(41), category: "Chill", isPrivate: false }).success).toBe(false);
    expect(createRoomFormSchema.safeParse({ name: "Good name", category: "Opera", isPrivate: false }).success).toBe(false);
  });
});

describe("addFriendFormSchema and editProfileFormSchema", () => {
  it("normalises usernames", () => {
    expect(addFriendFormSchema.parse({ username: " RaviMenon " }).username).toBe("ravimenon");
    expect(addFriendFormSchema.safeParse({ username: "no spaces" }).success).toBe(false);
  });

  it("limits the bio and requires a name", () => {
    const ok = { name: "Alex", username: "alex_r", bio: "" };
    expect(editProfileFormSchema.safeParse(ok).success).toBe(true);
    expect(editProfileFormSchema.safeParse({ ...ok, bio: "x".repeat(161) }).success).toBe(false);
    expect(editProfileFormSchema.safeParse({ ...ok, name: "   " }).success).toBe(false);
  });
});

describe("firstErrors", () => {
  it("keeps only the first message per field", () => {
    expect(firstErrors({ a: ["one", "two"], b: ["x"] })).toEqual({ a: "one", b: "x" });
    expect(firstErrors(undefined)).toEqual({});
  });
});
