/**
 * Input rules for the Phase 2 forms. They run in the browser to give instant,
 * friendly feedback. When real accounts and rooms arrive (Phases 4 and 6) the
 * SAME schemas must run again on the server: browser checks are a convenience,
 * never the security boundary.
 */
import { z } from "zod";

import { ROOM_CATEGORIES } from "@/types/content";

import { displayNameSchema, usernameSchema } from "./common";

const emailSchema = z
  .string()
  .trim()
  .min(1, "Enter your email address.")
  .max(254, "That email address is too long.")
  .pipe(z.email("Enter a valid email address, like name@example.com."));

const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters.")
  .max(128, "Use 128 characters or fewer.");

export const loginFormSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password."),
  remember: z.boolean(),
});

export const signupFormSchema = z
  .object({
    name: displayNameSchema,
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string().min(1, "Confirm your password."),
    acceptTerms: z.boolean().refine((value) => value, "Accept the terms to continue."),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "The passwords do not match.",
  });

export const createRoomFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "Give the room a name of at least 3 characters.")
    .max(40, "Use 40 characters or fewer."),
  category: z.enum(ROOM_CATEGORIES),
  isPrivate: z.boolean(),
});

export const addFriendFormSchema = z.object({
  username: usernameSchema,
});

export const editProfileFormSchema = z.object({
  name: displayNameSchema,
  username: usernameSchema,
  bio: z.string().trim().max(160, "Use 160 characters or fewer."),
});

export type LoginFormValues = z.infer<typeof loginFormSchema>;
export type SignupFormValues = z.infer<typeof signupFormSchema>;
export type CreateRoomFormValues = z.infer<typeof createRoomFormSchema>;
export type EditProfileFormValues = z.infer<typeof editProfileFormSchema>;

/** First message per field, ready to show under each input. */
export function firstErrors(
  fieldErrors: Record<string, string[]> | undefined,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [field, messages] of Object.entries(fieldErrors ?? {})) {
    const first = messages[0];
    if (first) result[field] = first;
  }
  return result;
}
