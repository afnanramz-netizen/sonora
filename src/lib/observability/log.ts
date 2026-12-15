import { describeError, safeFields, type LogFields } from "./redact";

export type LogLevel = "info" | "warn" | "error";

const EVENT_NAME = /^[a-z][a-z0-9_.:-]{0,59}$/;

/**
 * One log line as JSON: when, how serious, what happened, and a few safe fields. Fields go through
 * redact.ts first, so a secret or a sentence someone typed cannot end up here by accident. An
 * `error` field (an Error object) is reduced to its kind, codes and a scrubbed short message.
 */
export function buildLogLine(level: LogLevel, event: string, fields?: Readonly<Record<string, unknown>>, now: () => Date = () => new Date()): string {
  const { error, ...rest } = fields ?? {};
  const described: LogFields = {};
  if (error !== undefined) {
    const info = describeError(error);
    described["error_name"] = info.name;
    if (info.code !== undefined) described["error_code"] = info.code;
    if (info.status !== undefined) described["error_status"] = info.status;
    if (info.digest !== undefined) described["error_digest"] = info.digest;
    if (info.message !== undefined) described["error_message"] = info.message;
  }
  const line: Record<string, string | number | boolean> = { ts: now().toISOString(), level, event: EVENT_NAME.test(event) ? event : "invalid_event" };
  // A field can never overwrite the time, the level or the event.
  for (const [key, value] of Object.entries({ ...safeFields(rest), ...described })) if (!(key in line)) line[key] = value;
  return JSON.stringify(line);
}

/** Writes one structured, secret-free line to the host's log (on Vercel: the project's Logs). Never throws. */
export function logEvent(level: LogLevel, event: string, fields?: Readonly<Record<string, unknown>>): void {
  try {
    const line = buildLogLine(level, event, fields);
    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else console.log(line);
  } catch {
    // Logging must never break what it describes.
  }
}
