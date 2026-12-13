import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { getSupabasePublicConfig, isSupabaseConfigured } from "@/config/env.public";
import { getAppUrl } from "@/config/site";
import {
  SESSION_ONLY_COOKIE,
  applyCookiePolicy,
  shouldUseSecureCookies,
} from "@/lib/auth/cookie-policy";
import { DEFAULT_SIGNED_IN_PATH, loginUrlWithNext } from "@/lib/auth/redirect";
import { isGuestOnlyPath, isProtectedPath } from "@/lib/auth/routes";

function redirectTo(request: NextRequest, path: string, source?: NextResponse) {
  const response = NextResponse.redirect(new URL(path, request.url));
  // Keep any refreshed session cookies on the redirect as well.
  source?.cookies.getAll().forEach((cookie) => response.cookies.set(cookie));
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

/**
 * The gatekeeper that runs before pages render (called from src/proxy.ts):
 *
 *  1. Refreshes the session. Supabase access tokens last about an hour; this
 *     swaps in a fresh one (and writes the new cookies) so people stay signed in.
 *  2. Checks the login with getClaims(): the token signature is verified, not
 *     just read, so a forged cookie is rejected.
 *  3. Sends visitors without a login away from protected pages, and signed-in
 *     visitors away from the sign-in pages.
 *
 * This is the FIRST check, not the only one: pages and Server Actions check the
 * user again on the server (see src/lib/auth/session.ts).
 *
 * Without Supabase settings nobody can be signed in, so protected pages stay
 * closed (fail closed) and the sign-in page explains what is missing.
 */
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  const pathname = request.nextUrl.pathname;

  if (!isSupabaseConfigured()) {
    if (isProtectedPath(pathname)) {
      return redirectTo(request, loginUrlWithNext(`${pathname}${request.nextUrl.search}`));
    }
    return NextResponse.next({ request });
  }

  const { url, publishableKey } = getSupabasePublicConfig();
  const secure = shouldUseSecureCookies(getAppUrl(), process.env.NODE_ENV);
  const persistent = !request.cookies.has(SESSION_ONLY_COOKIE);

  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        const policed = applyCookiePolicy(cookiesToSet, { persistent, secure });
        // Let the rest of this request see the refreshed session...
        for (const { name, value } of policed) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        // ...and send it to the browser.
        for (const { name, value, options } of policed) {
          response.cookies.set(name, value, options);
        }
        for (const [key, value] of Object.entries(headers)) {
          response.headers.set(key, value);
        }
      },
    },
  });

  // Do not put code between createServerClient and getClaims: it refreshes the
  // session, and a mistake here logs people out at random.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);

  if (!signedIn && isProtectedPath(pathname)) {
    return redirectTo(
      request,
      loginUrlWithNext(`${pathname}${request.nextUrl.search}`),
      response,
    );
  }

  if (signedIn && isGuestOnlyPath(pathname)) {
    return redirectTo(request, DEFAULT_SIGNED_IN_PATH, response);
  }

  return response;
}
