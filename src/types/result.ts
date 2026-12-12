/**
 * One shape for "expected" failures (bad input, no permission, not found).
 * Server Actions and Route Handlers return these instead of throwing, which is
 * what the Next.js docs recommend. Unexpected bugs still throw and are caught
 * by the error boundaries.
 */

export type ErrorCode =
  | "validation_failed"
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "rate_limited"
  | "unavailable"
  | "internal";

/** Field name -> messages. "_form" is used for errors not tied to one field. */
export type FieldErrors = Record<string, string[]>;

export interface AppError {
  code: ErrorCode;
  message: string;
  fieldErrors?: FieldErrors;
}

export interface ActionFailure {
  ok: false;
  error: AppError;
}

export type ActionResult<T = void> = { ok: true; data: T } | ActionFailure;
