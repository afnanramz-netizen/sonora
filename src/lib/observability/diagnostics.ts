/**
 * Counts and states, never content.
 *
 * Parts of the app that hold something worth knowing when it goes wrong (the live
 * connection, voice, screen sharing) register a small reader here. A reader returns a few named
 * numbers, flags and one-word states, for example { connections: 1, channels: 5, socket: "open" }.
 * An error report carries a snapshot of them, so "voice failed" arrives with "3 peers, 1 failed,
 * socket open" instead of nothing. Nothing that a person typed, said or shared can pass through:
 * only numbers, booleans and short lowercase words are kept.
 */
export type DiagnosticValue = number | boolean | string;
export type DiagnosticReading = Record<string, DiagnosticValue>;
type Reader = () => Record<string, unknown>;

const readers = new Map<string, Reader>();
const WORD = /^[a-z][a-z0-9_.:-]{0,23}$/;
const NAME = /^[a-z][a-z0-9_-]{0,19}$/;

/** Adds (or replaces) a reader. Returns the function that removes it. */
export function registerDiagnostics(name: string, read: Reader): () => void {
  if (!NAME.test(name)) return () => {};
  readers.set(name, read);
  return () => {
    if (readers.get(name) === read) readers.delete(name);
  };
}

/** Only numbers, booleans and short words survive. */
export function sanitizeReading(reading: Record<string, unknown>): DiagnosticReading {
  const out: DiagnosticReading = {};
  let count = 0;
  for (const [key, value] of Object.entries(reading)) {
    if (count >= 16) break;
    if (!/^[a-z][A-Za-z0-9]{0,23}$/.test(key)) continue;
    if (typeof value === "number" && Number.isFinite(value)) out[key] = value;
    else if (typeof value === "boolean") out[key] = value;
    else if (typeof value === "string" && WORD.test(value)) out[key] = value;
    else continue;
    count += 1;
  }
  return out;
}

/** Everything registered, flattened to "live.connections": 1. A reader that throws is skipped. */
export function snapshotDiagnostics(): DiagnosticReading {
  const out: DiagnosticReading = {};
  let count = 0;
  for (const [name, read] of readers) {
    try {
      for (const [key, value] of Object.entries(sanitizeReading(read()))) {
        if (count >= 40) return out;
        out[`${name}.${key}`] = value;
        count += 1;
      }
    } catch {
      // A broken reader must not break the report.
    }
  }
  return out;
}
