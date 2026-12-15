/**
 * Which pages need a signed-in user. The proxy (src/proxy.ts) enforces these
 * before a page renders, and the signed-in layout checks again on the server.
 *
 * Public pages are everything not listed here: "/", the sign-in pages, the
 * email-link routes under /auth, /status and /api/health.
 */
export const PROTECTED_PREFIXES = [
  "/dashboard",
  "/discover",
  "/rooms",
  "/friends",
  "/messages",
  "/library",
  "/playlists",
  "/albums",
  "/artists",
  "/profile",
  "/u",
  "/insights",
  "/achievements",
  "/feed",
  "/people",
  "/settings",
] as const;

/**
 * Pages for people who are NOT signed in. A signed-in visitor is sent to the
 * dashboard instead. /reset-password is deliberately not here: the recovery
 * link signs you in so you can choose a new password.
 */
export const GUEST_ONLY_PATHS = ["/login", "/signup", "/forgot-password"] as const;

function matches(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((prefix) => matches(pathname, prefix));
}

export function isGuestOnlyPath(pathname: string): boolean {
  return GUEST_ONLY_PATHS.some((path) => matches(pathname, path));
}
