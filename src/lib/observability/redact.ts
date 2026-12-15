/**
 * What may be written to a log or sent to an error report, and what may not.
 *
 * The rule is simple: logs carry CODES, COUNTS and STATES, never what a person typed or
 * a secret. Callers are expected to pass only those. This file is the second wall: whatever
 * is passed is cut down before it is written.
 *
 *   - Field names that smell like a secret or like content are replaced, whatever the value.
 *   - A text value is kept only if it looks like an identifier (no spaces, short); anything
 *     that reads like a sentence is replaced by "[text]".
 *   - An error's own message (which can quote data, for example a database's "Key
 *     (username)=(sam) already exists") is kept ONLY after secrets, emails, addresses, ids and
 *     quoted values have been taken out, and cut to 200 characters.
 *
 * It is best effort for the error text, by nature; it is exact for the field names and shapes.
 */

export type LogValue = string | number | boolean;
export type LogFields = Record<string, LogValue>;

/** The log field that carries an error's message: kept as text, after scrubText takes the secrets and personal data out. */
export const ERROR_MESSAGE_KEY = "error_message";

const REDACTED = "[redacted]";
const TEXT = "[text]";

/** Field names that never carry a value into a log, whatever the value is. */
const DENIED_KEY =
  /pass(word|wd)?|secret|token|api[-_]?key|apikey|authorization|auth_?header|cookie|session|jwt|bearer|credential|signature|otp|verifier|refresh|private|(^|[_.-])key$|e-?mail|phone|^(body|text|content|query|search|q|title|caption|description|bio|message|msg|comment|reply|username|display_?name|file_?name|filename|url|href|ip|address|payload|data)$/i;

const KEY_SHAPE = /^[A-Za-z][A-Za-z0-9_.-]{0,39}$/;
/** A value that is an identifier or a short code, not a sentence. */
const IDENTIFIER = /^[A-Za-z0-9_.:\-/<>[\]]{1,80}$/;

const JWT = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g;
const API_KEY = /\b(?:sb|sk|pk|rk)_[A-Za-z0-9_]{8,}/g;
const BEARER = /\bBearer\s+\S+/gi;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const URL_IN_TEXT = /https?:\/\/[^\s"'<>)\]]+/g;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const IPV4 = /\b\d{1,3}(?:\.\d{1,3}){3}\b/g;
const IPV6 = /\b(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{1,4}\b/gi;
const DETAIL_VALUE = /=\([^)]*\)/g;
const OPAQUE = /\b[A-Za-z0-9+/_=-]{32,}\b/g;
const QUOTED_WITH_SPACE_OR_AT = /"[^"]*[\s@][^"]*"|'[^']*[\s@][^']*'/g;

function stripUrl(raw: string): string {
  try {
    const url = new URL(raw);
    // Origin and path only: no query, no fragment, no credentials.
    return `${url.origin}${url.pathname}`;
  } catch {
    return "[url]";
  }
}

/** Takes secrets and personal data out of free text and cuts it to `max` characters. */
export function scrubText(input: string, max = 200): string {
  const text = input
    .replace(JWT, "[jwt]")
    .replace(BEARER, "Bearer [token]")
    .replace(API_KEY, "[key]")
    .replace(EMAIL, "[email]")
    .replace(URL_IN_TEXT, stripUrl)
    .replace(UUID, "<id>")
    .replace(IPV4, "[ip]")
    .replace(IPV6, "[ip]")
    .replace(DETAIL_VALUE, "=(…)")
    .replace(QUOTED_WITH_SPACE_OR_AT, '"…"')
    .replace(OPAQUE, "[opaque]")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** A value that is, or contains, something that must never be logged. (No "g" flag, so it carries no state.) */
const SECRET_VALUE = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.|\b(?:sb|sk|pk|rk)_[A-Za-z0-9_]{8,}|\bBearer\s+\S+|[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]|\b[A-Za-z0-9+/_=-]{32,}\b/i;
const UUID_ONLY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function safeString(value: string): string {
  // An id is not a secret (and not something to hide from the logs): keep its shape, not its value.
  const flat = value.replace(UUID, "<id>").replace(/\s+/g, " ").trim();
  if (SECRET_VALUE.test(flat)) return REDACTED;
  if (IDENTIFIER.test(flat)) return flat;
  return TEXT;
}

/**
 * The fields of a log line or error report, cut down: only top-level strings, numbers and
 * booleans; names must look like names; secret-looking names and values and sentences are replaced.
 */
export function safeFields(fields: Readonly<Record<string, unknown>> | undefined): LogFields {
  const out: LogFields = {};
  if (!fields) return out;
  let count = 0;
  for (const [key, value] of Object.entries(fields)) {
    if (count >= 30) break;
    if (!KEY_SHAPE.test(key)) continue;
    if (value === undefined || value === null) continue;
    if (DENIED_KEY.test(key)) {
      out[key] = REDACTED;
      count += 1;
      continue;
    }
    if (typeof value === "number") {
      if (Number.isFinite(value)) out[key] = value;
    } else if (typeof value === "boolean") {
      out[key] = value;
    } else if (typeof value === "string") {
      // The one field that is allowed to be a sentence is an error's own message, and then only scrubbed.
      out[key] = key === ERROR_MESSAGE_KEY ? scrubText(value) : safeString(value);
    } else {
      continue; // objects and arrays are not logged; flatten what matters into a few named fields instead
    }
    count += 1;
  }
  return out;
}

export interface ErrorDescription {
  readonly name: string;
  readonly code?: string;
  readonly status?: number;
  readonly digest?: string;
  readonly message?: string;
}

const SHORT_TOKEN = /^[A-Za-z0-9_.:-]{1,40}$/;

/** The parts of an error that are safe to keep: its kind, its codes, and a scrubbed, short message. */
export function describeError(error: unknown): ErrorDescription {
  if (error instanceof Error || (typeof error === "object" && error !== null)) {
    const record = error as { name?: unknown; code?: unknown; status?: unknown; digest?: unknown; message?: unknown };
    const name = typeof record.name === "string" && SHORT_TOKEN.test(record.name) ? record.name : "Error";
    const code = typeof record.code === "string" || typeof record.code === "number" ? String(record.code) : undefined;
    const status = typeof record.status === "number" && Number.isFinite(record.status) ? record.status : undefined;
    const digest = typeof record.digest === "string" && SHORT_TOKEN.test(record.digest) ? record.digest : undefined;
    const message = typeof record.message === "string" && record.message.length > 0 ? scrubText(record.message) : undefined;
    return {
      name,
      ...(code !== undefined && SHORT_TOKEN.test(code) ? { code } : {}),
      ...(status !== undefined ? { status } : {}),
      ...(digest !== undefined ? { digest } : {}),
      ...(message ? { message } : {}),
    };
  }
  if (typeof error === "string") return { name: "NonError", message: scrubText(error) };
  return { name: "NonError" };
}

/** A path with ids and names taken out: "/rooms/<id>" and "/u/<name>", never a person's address. */
export function scrubPath(path: string): string {
  const parts = path.split("?")[0]!.split("#")[0]!.split("/").filter(Boolean).slice(0, 6);
  const cleaned = parts.map((part, index) => {
    if (parts[0] === "u" && index === 1) return "<name>";
    if (UUID_ONLY.test(part)) return "<id>";
    return /^[a-z0-9-]{1,40}$/.test(part) ? part : "<x>";
  });
  return `/${cleaned.join("/")}`;
}
