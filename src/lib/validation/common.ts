/**
 * Small building blocks reused by every feature's input schemas.
 * Limits here are proposals for the product; they are documented in
 * docs/API_CONTRACTS.md and can change before the feature that uses them ships.
 */
import { z } from "zod";

/** Control characters (tabs, newlines, NUL, ...) have no place in a name. */
const hasControlCharacter = (value: string) => /\p{Cc}/u.test(value);

export const uuidSchema = z.uuid();

/** Lower-case handle used in profile links and friend search. */
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9_]{3,24}$/,
    "Use 3 to 24 letters, numbers or underscores.",
  );

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a name.")
  .max(40, "Use 40 characters or fewer.")
  .refine((value) => !hasControlCharacter(value), "Remove special characters.");
