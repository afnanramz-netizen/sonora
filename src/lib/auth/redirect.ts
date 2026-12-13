/**
 * "Take me back to where I was going" after signing in, without letting an
 * attacker use our sign-in page to send people to another website.
 *
 * A link like /login?next=https://evil.example must never redirect off-site,
 * so the value is only accepted when it is a plain path on THIS site.
 */
export const DEFAULT_SIGNED_IN_PATH = "/dashboard";

const MAX_LENGTH = 512;
const PLACEHOLDER_ORIGIN = "https://sonora.invalid";

/** Pages that must never be a redirect target (they would loop or confuse). */
const BLOCKED_TARGETS = ["/login", "/signup", "/forgot-password", "/auth"];

function isBlocked(pathname: string): boolean {
  return BLOCKED_TARGETS.some(
    (blocked) => pathname === blocked || pathname.startsWith(`${blocked}/`),
  );
}

/**
 * Returns `raw` as a safe same-site path ("/rooms/abc?x=1"), or `fallback`.
 * Rejects: non-strings, anything not starting with a single "/", "//host",
 * backslashes, control characters, encoded tricks that resolve to another
 * origin, over-long values and the sign-in pages themselves.
 */
export function safeNextPath(
  raw: unknown,
  fallback: string = DEFAULT_SIGNED_IN_PATH,
): string {
  if (typeof raw !== "string") return fallback;
  if (raw.length === 0 || raw.length > MAX_LENGTH) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//")) return fallback;
  if (raw.includes("\\") || /[\u0000-\u001f\u007f]/.test(raw)) return fallback;

  let resolved: URL;
  try {
    resolved = new URL(raw, PLACEHOLDER_ORIGIN);
  } catch {
    return fallback;
  }
  // If the browser would resolve it anywhere else, it is not a local path.
  if (resolved.origin !== PLACEHOLDER_ORIGIN) return fallback;
  if (isBlocked(resolved.pathname)) return fallback;

  return `${resolved.pathname}${resolved.search}${resolved.hash}`;
}

/** The sign-in URL that remembers where the visitor was heading. */
export function loginUrlWithNext(destination: string): string {
  const next = safeNextPath(destination, "");
  return next ? `/login?next=${encodeURIComponent(next)}` : "/login";
}
