/** Small helpers shared by the sign-in forms. */

/** Reads a text field from a form, as a string ("" when missing). */
export function fieldText(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

/**
 * Moves keyboard focus to the first field that has a problem, so keyboard and
 * screen-reader users land right on it.
 */
export function focusFirstError(form: HTMLFormElement, errors: Record<string, string>) {
  const first = Object.keys(errors)[0];
  const field = first ? form.elements.namedItem(first) : null;
  if (field instanceof HTMLElement) field.focus();
}
