import "server-only";

import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";

import { getAppUrl } from "@/config/site";
import { getSupabasePublicConfig } from "@/config/env.public";
import { SPOTIFY_CONNECTION_COOKIE } from "@/lib/music/spotify/connection";
import {
  SESSION_ONLY_COOKIE,
  applyCookiePolicy,
  isSupabaseCookie,
  sessionOnlyMarkerOptions,
  shouldUseSecureCookies,
} from "@/lib/auth/cookie-policy";

/**
 * A Supabase client for the SERVER (Server Components, Server Actions and Route
 * Handlers). It acts as the signed-in visitor: it reads their session from the
 * request cookies, and every database or storage call it makes is limited by
 * Row Level Security as that visitor.
 *
 * Create one per request and do not share it between requests.
 *
 * Writing cookies from a Server Component is not allowed by Next.js. When the
 * library tries (after a token refresh), the error is swallowed on purpose:
 * src/proxy.ts has already refreshed the session before the page renders.
 *
 * `persistent` is only passed when signing in: it records the "Remember me"
 * choice. Every other call reads the choice back from the marker cookie.
 */
export async function createSupabaseServerClient(options?: {
  persistent?: boolean;
}) {
  const { url, publishableKey } = getSupabasePublicConfig();
  const cookieStore = await cookies();
  // Creating the client and checking a session read the clock. Say that
  // request-time work follows so Next.js keeps it out of any prerender.
  await io();
  const secure = shouldUseSecureCookies(getAppUrl(), process.env.NODE_ENV);

  const persistent = options?.persistent ?? !cookieStore.has(SESSION_ONLY_COOKIE);

  return createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options: cookieOptions } of applyCookiePolicy(
            cookiesToSet,
            { persistent, secure },
          )) {
            cookieStore.set(name, value, cookieOptions);
          }
          // Remember the sign-in choice (only when it was passed explicitly).
          if (options?.persistent === false) {
            cookieStore.set(SESSION_ONLY_COOKIE, "1", sessionOnlyMarkerOptions(secure));
          } else if (options?.persistent === true) {
            cookieStore.delete(SESSION_ONLY_COOKIE);
          }
        } catch {
          // Called from a Server Component, where cookies are read-only.
        }
      },
    },
  });
}

/**
 * Removes every session cookie and the "Remember me" marker. Called on sign-out
 * as a belt-and-braces step: even if the request to Supabase fails (network
 * down), this browser is signed out.
 */
export async function clearAuthCookies() {
  const cookieStore = await cookies();
  for (const { name } of cookieStore.getAll()) {
    if (isSupabaseCookie(name)) cookieStore.delete(name);
  }
  cookieStore.delete(SESSION_ONLY_COOKIE);
  // A Spotify connection must not outlive the SONORA session it belongs to.
  cookieStore.delete(SPOTIFY_CONNECTION_COOKIE);
}
