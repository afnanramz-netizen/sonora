import { sanitizeReading } from "./diagnostics";
import { WHERE_PATTERN, type ErrorRecord } from "./report";
import { safeFields, scrubPath, scrubText } from "./redact";

const SHORT_TOKEN = /^[A-Za-z0-9_.:-]{1,40}$/;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * What the server keeps of an error report a browser sent. The sender is anyone on the internet, so
 * NOTHING is trusted: every field is checked again, text is scrubbed again, unknown fields are
 * dropped, and a new, clean record is built. Returns null for anything that is not a report.
 */
export function parseClientErrorReport(body: unknown): ErrorRecord | null {
  if (!isRecord(body)) return null;
  const where = typeof body.where === "string" && WHERE_PATTERN.test(body.where) ? body.where : null;
  if (!where) return null;

  const name = typeof body.name === "string" && SHORT_TOKEN.test(body.name) ? body.name : "Error";
  const code = typeof body.code === "string" && SHORT_TOKEN.test(body.code) ? body.code : undefined;
  const status = typeof body.status === "number" && Number.isInteger(body.status) && body.status >= 100 && body.status <= 599 ? body.status : undefined;
  const digest = typeof body.digest === "string" && SHORT_TOKEN.test(body.digest) ? body.digest : undefined;
  const message = typeof body.message === "string" && body.message.length > 0 ? scrubText(body.message.slice(0, 1000)) : undefined;
  const path = typeof body.path === "string" ? scrubPath(body.path.slice(0, 300)) : undefined;

  return {
    where,
    name,
    ...(code !== undefined ? { code } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(digest !== undefined ? { digest } : {}),
    ...(message ? { message } : {}),
    ...(path ? { path } : {}),
    context: isRecord(body.context) ? safeFields(body.context) : {},
    diagnostics: isRecord(body.diagnostics) ? sanitizeDiagnostics(body.diagnostics) : {},
    ...(typeof body.online === "boolean" ? { online: body.online } : {}),
    ...(typeof body.visible === "boolean" ? { visible: body.visible } : {}),
  };
}

/** Diagnostic names arrive as "live.connections": one lowercase area, a dot, one name. */
function sanitizeDiagnostics(input: Record<string, unknown>): Record<string, number | boolean | string> {
  const out: Record<string, number | boolean | string> = {};
  const flat: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input).slice(0, 60)) {
    if (/^[a-z][a-z0-9_-]{0,19}\.[a-z][A-Za-z0-9]{0,23}$/.test(key)) flat[key] = value;
  }
  // sanitizeReading's key rule has no dots, so check values with a stand-in key and keep the real one.
  for (const [key, value] of Object.entries(flat)) {
    const checked = sanitizeReading({ x: value });
    if ("x" in checked) out[key] = checked["x"]!;
  }
  return out;
}
