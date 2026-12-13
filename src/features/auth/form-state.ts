/**
 * What a sign-in Server Action sends back to its form. It must be plain data
 * (it travels from the server to the browser). Passwords are NEVER echoed back:
 * only harmless inputs such as the email or name, so the form can refill itself.
 */
export type FormStatus = "idle" | "error" | "success";

export interface FormState<TOutcome = undefined> {
  status: FormStatus;
  /** A message for the whole form (shown in an alert box). */
  message?: string;
  /** One message per field, keyed by the input's name. */
  fieldErrors?: Record<string, string>;
  /** Non-secret values to refill the form with after an error. */
  values?: Record<string, string>;
  /** What happened, for the form to react to (e.g. show the "check your email" screen). */
  outcome?: TOutcome;
}

export const idleState: FormState<never> = { status: "idle" };

export function errorState(
  message: string,
  options?: { fieldErrors?: Record<string, string>; values?: Record<string, string> },
): FormState<never> {
  const state: FormState<never> = { status: "error", message };
  if (options?.fieldErrors) state.fieldErrors = options.fieldErrors;
  if (options?.values) state.values = options.values;
  return state;
}
