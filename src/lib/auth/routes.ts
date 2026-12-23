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

/**
 * The path as the router will read it. One page can be asked for in many spellings ("/%61dmin/users", "/admin%2Fusers",
 * "//admin/./users"): the router undoes the percent-encoding and tidies the rest, but the proxy is handed the spelling that
 * was SENT, so a check on that raw text could be walked around while the page still opened (found on the live site: the page's
 * own check then turned the visitor away, but the first gatekeeper never saw them). Every check on a path asks about THIS
 * version. It undoes percent-encoding up to three times (a layer in front may already have undone one), reads a backslash as a
 * slash, and drops empty, "." and ".." parts. It never throws: a broken %-sequence is left as it is. Used only to DECIDE;
 * a path that is passed on (such as a "go back to" address) keeps the spelling it came with.
 */
export function routedPath(pathname: string): string {
  let current = pathname;
  for (let pass = 0; pass < 3; pass += 1) {
    const next = current.replace(/%([0-9a-fA-F]{2})/g, (_match, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
    if (next === current) break;
    current = next;
  }
  const kept: string[] = [];
  for (const part of current.replace(/\\/g, "/").split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") kept.pop();
    else kept.push(part);
  }
  return `/${kept.join("/")}`;
}

function matches(pathname: string, base: string): boolean {
  const routed = routedPath(pathname);
  return routed === base || routed.startsWith(`${base}/`);
}

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((prefix) => matches(pathname, prefix));
}

export function isGuestOnlyPath(pathname: string): boolean {
  return GUEST_ONLY_PATHS.some((path) => matches(pathname, path));
}
