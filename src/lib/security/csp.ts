/**
 * The Content-Security-Policy SONORA sends (Phase 11A), and the reader for the
 * violation reports browsers send back. Pure functions, so both are unit tested.
 *
 * Why it is REPORT-ONLY for now: a policy that is wrong would break the site, and
 * SONORA uses several outside services (Spotify's player, YouTube's player, GIPHY,
 * Supabase). In report-only mode the browser changes nothing and reports what it
 * WOULD have blocked; the list of reports shows what to fix before the policy is
 * enforced (Phase 12).
 *
 * Why scripts still allow 'unsafe-inline': Next.js writes small inline scripts into
 * every page, and a nonce for them needs every page rendered fresh on every request,
 * which SONORA's cached and partly prerendered pages do not allow (Next.js docs,
 * "Content Security Policy": nonces and Partial Prerendering are incompatible). What
 * the policy still does: no script, frame, form or connection to anywhere not listed,
 * no plug-ins, no base-tag tricks, and no framing of SONORA by other sites.
 */

export const CSP_REPORT_PATH = "/api/v1/csp-report";

export interface CspOptions {
  /** NEXT_PUBLIC_SUPABASE_URL, if known (the exact project is then the only one allowed). */
  readonly supabaseUrl?: string;
}

/** https:// and wss:// for one origin, or null when the value is not a URL. */
function originPair(value: string | undefined): string[] {
  if (!value) return [];
  try {
    const url = new URL(value);
    return [`https://${url.host}`, `wss://${url.host}`];
  } catch {
    return [];
  }
}

export function buildContentSecurityPolicy(options: CspOptions = {}): string {
  const supabase = originPair(options.supabaseUrl);
  const supabaseOrigins = supabase.length > 0 ? supabase : ["https://*.supabase.co", "wss://*.supabase.co"];
  const supabaseHttps = supabaseOrigins.filter((o) => o.startsWith("https://"));

  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", "https://sdk.scdn.co", "https://www.youtube.com", "https://s.ytimg.com"],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", ...supabaseHttps, "https://*.scdn.co", "https://*.ytimg.com", "https://*.giphy.com"],
    "font-src": ["'self'", "data:"],
    "media-src": ["'self'", "blob:", ...supabaseHttps, "https://*.giphy.com", "https://*.scdn.co"],
    "connect-src": ["'self'", ...supabaseOrigins, "https://api.spotify.com", "https://*.spotify.com", "wss://*.spotify.com", "https://*.scdn.co", "https://www.youtube.com"],
    "frame-src": ["https://www.youtube.com", "https://www.youtube-nocookie.com", "https://sdk.scdn.co", "https://open.spotify.com"],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
    "report-uri": [CSP_REPORT_PATH],
  };
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

/* ---- Reading what browsers send back ------------------------------------ */

export interface CspViolationSummary {
  /** The rule that was broken, e.g. "script-src-elem". */
  readonly directive: string;
  /** Only the origin of what was blocked ("https://example.com"), or "inline", "eval", "data", "blob", "self". */
  readonly blocked: string;
  /** The page path (no address parts after it, no query, no fragment). */
  readonly page: string;
  readonly disposition: "report" | "enforce";
}

const MAX_FIELD = 120;
const clip = (value: unknown) => (typeof value === "string" ? value.slice(0, MAX_FIELD) : "");

function originOnly(value: string): string {
  if (value === "" || value === "inline" || value === "eval" || value === "self" || value === "data" || value === "blob") return value || "unknown";
  try {
    const url = new URL(value);
    if (url.protocol === "data:" || url.protocol === "blob:") return url.protocol.slice(0, -1);
    return url.origin === "null" ? url.protocol.slice(0, -1) : url.origin;
  } catch {
    return "other";
  }
}

function pathOnly(value: string): string {
  try {
    return new URL(value).pathname.slice(0, MAX_FIELD);
  } catch {
    return "";
  }
}

/**
 * One violation, cut down to four harmless fields. Accepts the older report format
 * ({ "csp-report": {...} }) and the newer one ([{ type: "csp-violation", body: {...} }]).
 * Anything else, or anything malformed, gives null. Deliberately drops the sample of
 * the blocked code, the full addresses and the policy text.
 */
export function summarizeCspReports(body: unknown): CspViolationSummary[] {
  const found: unknown[] = [];
  if (Array.isArray(body)) {
    for (const item of body.slice(0, 10)) {
      if (item && typeof item === "object" && (item as { type?: unknown }).type === "csp-violation") found.push((item as { body?: unknown }).body);
    }
  } else if (body && typeof body === "object" && "csp-report" in body) {
    found.push((body as { "csp-report": unknown })["csp-report"]);
  }
  const out: CspViolationSummary[] = [];
  for (const report of found) {
    if (!report || typeof report !== "object") continue;
    const r = report as Record<string, unknown>;
    const directive = clip(r["effective-directive"] ?? r["effectiveDirective"] ?? r["violated-directive"] ?? r["violatedDirective"]);
    if (!/^[a-z-]{3,40}$/.test(directive.split(" ")[0] ?? "")) continue;
    const blocked = clip(r["blocked-uri"] ?? r["blockedURL"] ?? r["blockedUri"]);
    const page = clip(r["document-uri"] ?? r["documentURL"] ?? r["documentUri"]);
    const disposition = r["disposition"] === "enforce" ? "enforce" : "report";
    out.push({ directive: directive.split(" ")[0]!, blocked: originOnly(blocked), page: pathOnly(page), disposition });
  }
  return out;
}
