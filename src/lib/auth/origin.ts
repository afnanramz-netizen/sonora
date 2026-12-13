import "server-only";

import { headers } from "next/headers";

import { getAppUrl } from "@/config/site";

/**
 * The address links in emails should point back to. In production it is always
 * NEXT_PUBLIC_APP_URL (never read from the request: a forged Host header must
 * not be able to steer an email link). While developing it may be the address
 * the dev server is actually running on, so any local port works.
 */
export async function getEmailRedirectOrigin(): Promise<string> {
  if (process.env.NODE_ENV === "production") return getAppUrl();
  const requestHeaders = await headers();
  const origin = requestHeaders.get("origin");
  if (origin && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  const host = requestHeaders.get("host");
  if (host && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return `http://${host}`;
  return getAppUrl();
}
