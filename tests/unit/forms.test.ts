import { describe, expect, it } from "vitest";

import {
  addFriendFormSchema,
  changePasswordFormSchema,
  createRoomFormSchema,
  editProfileFormSchema,
  firstErrors,
  forgotPasswordFormSchema,
  loginFormSchema,
  resetPasswordFormSchema,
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
    const long = `${"a".repeat(72)}1`; // 73 characters: one over the limit Supabase can hash
    expect(signupFormSchema.safeParse({ ...validSignup, password: long, confirmPassword: long }).success).toBe(false);
  });
});

describe("password rules", () => {
  it.each([
    ["short1", "Use at least 8 characters."],
    ["onlyletters", "Include at least one number."],
    ["12345678", "Include at least one letter."],
  ])("rejects %j", (password, message) => {
    const result = parseInput(signupFormSchema, { ...validSignup, password, confirmPassword: password });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(firstErrors(result.error.fieldErrors).password).toBe(message);
  });

  it("accepts letters from any language and a passphrase", () => {
    const password = "correct horse 7 battery";
    expect(signupFormSchema.safeParse({ ...validSignup, password, confirmPassword: password }).success).toBe(true);
    expect(signupFormSchema.safeParse({ ...validSignup, password: "пароль1234", confirmPassword: "пароль1234" }).success).toBe(true);
  });
});

describe("password-flow schemas", () => {
  it("forgot password needs a valid email", () => {
    expect(forgotPasswordFormSchema.safeParse({ email: " a@example.com " }).success).toBe(true);
    expect(forgotPasswordFormSchema.safeParse({ email: "nope" }).success).toBe(false);
  });

  it("reset password needs matching, strong passwords", () => {
    expect(resetPasswordFormSchema.safeParse({ password: "longenough1", confirmPassword: "longenough1" }).success).toBe(true);
    expect(resetPasswordFormSchema.safeParse({ password: "longenough1", confirmPassword: "different1" }).success).toBe(false);
    expect(resetPasswordFormSchema.safeParse({ password: "short", confirmPassword: "short" }).success).toBe(false);
  });

  it("change password must differ from the current one", () => {
    const base = { currentPassword: "oldpassw0rd", password: "newpassw0rd", confirmPassword: "newpassw0rd" };
    expect(changePasswordFormSchema.safeParse(base).success).toBe(true);
    const same = parseInput(changePasswordFormSchema, { ...base, password: "oldpassw0rd", confirmPassword: "oldpassw0rd" });
    expect(same.ok).toBe(false);
    expect(changePasswordFormSchema.safeParse({ ...base, currentPassword: "" }).success).toBe(false);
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

  it("cleans the genre and interest lists", () => {
    const result = editProfileFormSchema.parse({
      name: "Alex",
      username: "alex_r",
      bio: "",
      favoriteGenres: [" Jazz ", "jazz", "", "Lo-fi"],
      listeningInterests: [],
    });
    expect(result.favoriteGenres).toEqual(["Jazz", "Lo-fi"]);
    expect(result.listeningInterests).toEqual([]);
  });

  it("defaults the lists to empty and enforces the database limits", () => {
    const base = { name: "Alex", username: "alex_r", bio: "" };
    expect(editProfileFormSchema.parse(base).favoriteGenres).toEqual([]);
    expect(editProfileFormSchema.safeParse({ ...base, favoriteGenres: Array.from({ length: 9 }, (_, i) => `g${i}`) }).success).toBe(false);
    expect(editProfileFormSchema.safeParse({ ...base, favoriteGenres: ["x".repeat(31)] }).success).toBe(false);
    expect(editProfileFormSchema.safeParse({ ...base, favoriteGenres: ["bad\u0007tag"] }).success).toBe(false);
  });
});

describe("firstErrors", () => {
  it("keeps only the first message per field", () => {
    expect(firstErrors({ a: ["one", "two"], b: ["x"] })).toEqual({ a: "one", b: "x" });
    expect(firstErrors(undefined)).toEqual({});
  });
});
