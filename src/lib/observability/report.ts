import { snapshotDiagnostics, type DiagnosticReading } from "./diagnostics";
import { logEvent } from "./log";
import { describeError, safeFields, scrubPath, type ErrorDescription, type LogFields } from "./redact";

/**
 * Central error reporting.
 *
 *     reportError(error, "voice.connect", { phase: "joining" });
 *
 * - `where` names the place, in lowercase words ("room.live", "voice.connect").
 * - `context` is a few safe fields (codes, counts, states). Anything that looks like a secret or
 *   a sentence is replaced before it goes anywhere (redact.ts).
 *
 * On the SERVER the report is written as one structured log line. In the BROWSER it is sent to
 * POST /api/v1/client-error (which writes the same kind of line), carrying a snapshot of the
 * app's counts and states (diagnostics.ts); each page sends at most 10 reports and never the
 * same one twice, so a loop cannot flood the logs.
 *
 * Integration point for a monitoring service: call setErrorSink(record => ...) once, in client or
 * server code, and every report (already redacted) is also handed to it. Nothing is installed, and
 * no service receives anything, until someone does that on purpose.
 */
export interface ErrorRecord extends ErrorDescription {
  readonly where: string;
  readonly path?: string;
  readonly context: LogFields;
  readonly diagnostics: DiagnosticReading;
  readonly online?: boolean;
  readonly visible?: boolean;
}

export type ErrorSink = (record: ErrorRecord) => void;

export const WHERE_PATTERN = /^[a-z][a-z0-9_.:-]{0,59}$/;
export const MAX_REPORTS_PER_PAGE = 10;

export interface ReporterEnvironment {
  readonly runsInBrowser: boolean;
  /** Browser: hand the record to the server. */
  readonly send: (record: ErrorRecord) => void;
  /** Server: write the record to the log. */
  readonly log: (record: ErrorRecord) => void;
  readonly path: () => string | undefined;
  readonly state: () => { online?: boolean; visible?: boolean };
  readonly maxPerPage?: number;
}

export function createReporter(env: ReporterEnvironment) {
  let sink: ErrorSink | null = null;
  const seen = new Set<string>();
  let sent = 0;

  return {
    setSink(next: ErrorSink | null): void {
      sink = next;
    },

    /** Never throws, whatever it is given. */
    report(error: unknown, where: string, context?: Readonly<Record<string, unknown>>): void {
      try {
        const description = describeError(error);
        const path = env.runsInBrowser ? env.path() : undefined;
        const record: ErrorRecord = {
          where: WHERE_PATTERN.test(where) ? where : "unknown",
          ...description,
          ...(path ? { path: scrubPath(path) } : {}),
          context: safeFields(context),
          diagnostics: env.runsInBrowser ? snapshotDiagnostics() : {},
          ...(env.runsInBrowser ? env.state() : {}),
        };

        if (env.runsInBrowser) {
          const key = [record.where, record.name, record.code ?? "", record.digest ?? "", (record.message ?? "").slice(0, 60)].join("|");
          if (seen.has(key) || sent >= (env.maxPerPage ?? MAX_REPORTS_PER_PAGE)) return;
          seen.add(key);
          sent += 1;
          env.send(record);
        } else {
          env.log(record);
        }
        // A broken sink throws into the catch below: it cannot break reporting.
        sink?.(record);
      } catch {
        // Reporting an error must never cause one.
      }
    },
  };
}

/** The record as flat, safe log fields. */
export function recordToLogFields(record: ErrorRecord): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = { where: record.where, error_name: record.name };
  if (record.code !== undefined) out["error_code"] = record.code;
  if (record.status !== undefined) out["error_status"] = record.status;
  if (record.digest !== undefined) out["error_digest"] = record.digest;
  if (record.message !== undefined) out["error_message"] = record.message;
  if (record.path !== undefined) out["path"] = record.path;
  if (record.online !== undefined) out["online"] = record.online;
  if (record.visible !== undefined) out["visible"] = record.visible;
  for (const [key, value] of Object.entries(record.context)) out[`ctx_${key}`] = value;
  // (Already clean: built from the registered readers, or re-checked by the server. The logger cuts them down once more.)
  for (const [key, value] of Object.entries(record.diagnostics)) out[`diag_${key}`] = value;
  return out;
}

const inBrowser = typeof window !== "undefined";

const reporter = createReporter({
  runsInBrowser: inBrowser,
  send: (record) => {
    void fetch("/api/v1/client-error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(record),
      keepalive: true,
    }).catch(() => {});
  },
  log: (record) => logEvent("error", "server_error", recordToLogFields(record)),
  path: () => (inBrowser ? window.location.pathname : undefined),
  state: () => ({
    online: typeof navigator === "undefined" ? undefined : navigator.onLine,
    visible: typeof document === "undefined" ? undefined : document.visibilityState === "visible",
  }),
});

export const reportError = reporter.report;
export const setErrorSink = reporter.setSink;
