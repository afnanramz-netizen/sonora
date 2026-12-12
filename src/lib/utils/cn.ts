export type ClassValue = string | false | null | undefined;

/**
 * Joins class names, skipping empty values.
 * It does not resolve conflicting Tailwind classes; if that becomes a need,
 * swap in tailwind-merge here and nothing else has to change.
 */
export function cn(...values: ClassValue[]): string {
  return values.filter(Boolean).join(" ");
}
