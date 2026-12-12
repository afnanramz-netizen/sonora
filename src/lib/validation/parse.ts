import type { z } from "zod";

import { fail, ok } from "@/lib/utils/result";
import type { ActionResult, FieldErrors } from "@/types/result";

/** Groups Zod issues by field so forms can show each message in place. */
export function toFieldErrors(error: z.ZodError): FieldErrors {
  const fieldErrors: FieldErrors = {};
  for (const issue of error.issues) {
    const field = issue.path.length > 0 ? issue.path.join(".") : "_form";
    (fieldErrors[field] ??= []).push(issue.message);
  }
  return fieldErrors;
}

/**
 * Validates untrusted input (form data, JSON bodies, query strings) and
 * returns an ActionResult instead of throwing.
 */
export function parseInput<S extends z.ZodType>(
  schema: S,
  input: unknown,
): ActionResult<z.output<S>> {
  const result = schema.safeParse(input);
  if (result.success) return ok(result.data);
  return fail(
    "validation_failed",
    "Some fields are invalid.",
    toFieldErrors(result.error),
  );
}
