/**
 * Input rules for SONORA's forms. They run in the browser to give instant,
 * friendly feedback AND again on the server in every Server Action (sign-up,
 * sign-in, password change, profile update): browser checks are a convenience,
 * never the security boundary. Rooms and friends reuse the same pattern when
 * they become real (later phases).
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

/**
 * Rules for a NEW password. 72 is Supabase's own upper limit (the hashing
 * method ignores anything beyond it), so longer values are refused up front.
 * Keep these in step with Authentication > Providers > Email > password
 * requirements in the Supabase dashboard (docs/SECURITY_PLAN.md, section 4).
 */
export const newPasswordSchema = z
  .string()
  .min(8, "Use at least 8 characters.")
  .max(72, "Use 72 characters or fewer.")
  .regex(/\p{L}/u, "Include at least one letter.")
  .regex(/\p{N}/u, "Include at least one number.");

export const loginFormSchema = z.object({
  email: emailSchema,
  // No strength rules at sign-in: old passwords must still work. Only a sanity cap.
  password: z.string().min(1, "Enter your password.").max(256, "That password is too long."),
  remember: z.boolean(),
});

export const signupFormSchema = z
  .object({
    name: displayNameSchema,
    email: emailSchema,
    password: newPasswordSchema,
    confirmPassword: z.string().min(1, "Confirm your password."),
    acceptTerms: z.boolean().refine((value) => value, "Accept the terms to continue."),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "The passwords do not match.",
  });

export const forgotPasswordFormSchema = z.object({ email: emailSchema });

export const resetPasswordFormSchema = z
  .object({
    password: newPasswordSchema,
    confirmPassword: z.string().min(1, "Confirm your new password."),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "The passwords do not match.",
  });

export const changePasswordFormSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password.").max(256),
    password: newPasswordSchema,
    confirmPassword: z.string().min(1, "Confirm your new password."),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "The passwords do not match.",
  })
  .refine((data) => data.password !== data.currentPassword, {
    path: ["password"],
    message: "Choose a password you are not using now.",
  });

export const resendVerificationSchema = z.object({ email: emailSchema });

/**
 * Favourite genres and listening interests: up to 8 short labels. Blanks are
 * dropped and repeats (ignoring capital letters) are merged, so the database
 * limits are never hit by accident.
 */
export const MAX_TAGS = 8;
export const MAX_TAG_LENGTH = 30;

export const tagListSchema = z
  .array(
    z
      .string()
      .trim()
      .max(MAX_TAG_LENGTH, `Use ${MAX_TAG_LENGTH} characters or fewer per item.`)
      .refine((value) => !/[\u0000-\u001f\u007f-\u009f]/.test(value), "Remove special characters."),
  )
  .transform((items) => {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of items) {
      const key = item.toLowerCase();
      if (item === "" || seen.has(key)) continue;
      seen.add(key);
      result.push(item);
    }
    return result;
  })
  .refine((items) => items.length <= MAX_TAGS, `Choose up to ${MAX_TAGS}.`);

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
  favoriteGenres: tagListSchema.default([]),
  listeningInterests: tagListSchema.default([]),
});

export type LoginFormValues = z.infer<typeof loginFormSchema>;
export type ForgotPasswordFormValues = z.infer<typeof forgotPasswordFormSchema>;
export type ResetPasswordFormValues = z.infer<typeof resetPasswordFormSchema>;
export type ChangePasswordFormValues = z.infer<typeof changePasswordFormSchema>;
export type SignupFormValues = z.infer<typeof signupFormSchema>;
export type CreateRoomFormValues = z.infer<typeof createRoomFormSchema>;
export type EditProfileFormValues = z.input<typeof editProfileFormSchema>;
export type EditProfileData = z.output<typeof editProfileFormSchema>;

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
