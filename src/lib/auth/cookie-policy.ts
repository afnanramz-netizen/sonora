/**
 * How SONORA's session cookies are written. Pure functions, so the rules can
 * be unit tested without a browser or a server.
 *
 * Supabase stores the session in cookies named "sb-<project>-auth-token" (split
 * into ".0", ".1" chunks when large). On their own they last about a year and
 * can be read by page scripts. SONORA tightens that:
 *
 *   - HttpOnly: page scripts cannot read the tokens, so an XSS bug cannot steal
 *     the session. (We run no Supabase client in the browser, so none needs to.)
 *   - SameSite=Lax: the cookie is not sent on cross-site POSTs (CSRF defence).
 *   - Secure on https: the cookie never travels over plain http in production.
 *   - "Remember me" off: the cookies become browser-session cookies that vanish
 *     when the browser closes. A small marker cookie records that choice so the
 *     proxy keeps honouring it every time the session is refreshed.
 */
export const SESSION_ONLY_COOKIE = "sonora-session-only";

export interface CookieToWrite {
  name: string;
  value: string;
  options: Record<string, unknown> & {
    maxAge?: number;
    expires?: Date;
  };
}

/** Whether a cookie is one of Supabase's own (as opposed to our marker). */
export function isSupabaseCookie(name: string): boolean {
  return name.startsWith("sb-");
}

export function shouldUseSecureCookies(appUrl: string, nodeEnv?: string): boolean {
  if (appUrl.startsWith("https://")) return true;
  const isLocal = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/.test(appUrl);
  return nodeEnv === "production" && !isLocal;
}

export interface CookiePolicy {
  /** False when the visitor did not tick "Remember me". */
  persistent: boolean;
  secure: boolean;
}

/**
 * Applies the rules above to the cookies Supabase wants to write.
 * Cookies being DELETED (empty value or maxAge 0) keep their expiry so the
 * browser really removes them.
 */
export function applyCookiePolicy(
  cookies: readonly CookieToWrite[],
  policy: CookiePolicy,
): CookieToWrite[] {
  return cookies.map(({ name, value, options }) => {
    const next: CookieToWrite["options"] = {
      ...options,
      path: "/",
      sameSite: "lax",
      httpOnly: true,
      secure: policy.secure,
    };
    const deleting = value === "" || options.maxAge === 0;
    if (!policy.persistent && !deleting) {
      delete next.maxAge;
      delete next.expires;
    }
    return { name, value, options: next };
  });
}

/** Options for our own marker cookie (always a browser-session cookie). */
export function sessionOnlyMarkerOptions(secure: boolean) {
  return {
    path: "/",
    sameSite: "lax" as const,
    httpOnly: true,
    secure,
  };
}
