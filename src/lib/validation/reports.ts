import { z } from "zod";

import { REPORT_DETAILS_MAX, REPORT_REASONS } from "@/lib/rooms/settings";

import { uuidSchema } from "./common";

const hasControlCharacter = (value: string) => /[\u0000-\u0008\u000b-\u001f\u007f]/.test(value);

const reason = z.enum(REPORT_REASONS.map((r) => r.value) as [string, ...string[]]);
const details = z
  .string()
  .trim()
  .max(REPORT_DETAILS_MAX, `Use ${REPORT_DETAILS_MAX} characters or fewer.`)
  .refine((value) => !hasControlCharacter(value), "Remove special characters.")
  .transform((value) => (value.length === 0 ? null : value))
  .optional();

/** Reporting a person: who, why, and a few optional words. The same reasons as for a room. */
export const reportPersonSchema = z.object({ userId: uuidSchema, reason, details });

/** Reporting a message: which, why, and a few optional words. */
export const reportMessageSchema = z.object({ messageId: uuidSchema, reason, details });
