import { reportError } from "./report";

/**
 * Called where an unexpected database or service error is about to be shown to a person as the
 * generic "could not be loaded / saved, try again". The person sees plain words; the log gets the
 * error's kind, its codes and a scrubbed short message, and WHICH operation it was (the plain
 * sentence turned into a word like "your_rooms_could_not_be_loaded"). Never the data involved.
 */
export function reportUnexpectedFailure(domain: string, error: unknown, fallback: string): void {
  reportError(error, `failure.${domain}`, { op: fallback.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) });
}
