/**
 * Cross-site request forgery guard for Route Handlers. (Server Actions get
 * this check from Next.js itself.) A state-changing request must come from a
 * page on this same site: the browser's Origin header names the page's site,
 * and it has to match the site being called.
 *
 * Cookies are already SameSite=Lax, which stops browsers attaching them to
 * cross-site POSTs; this is the second, independent layer.
 */
export function isSameOriginRequest(headers: Pick<Headers, "get">, requestHost: string): boolean {
  const origin = headers.get("origin");
  if (!origin) {
    // Some same-site requests omit Origin. Accept only if the browser says it is same-origin.
    return headers.get("sec-fetch-site") === "same-origin";
  }
  try {
    const originHost = new URL(origin).host;
    const forwardedHost = headers.get("x-forwarded-host");
    return originHost === requestHost || (forwardedHost !== null && originHost === forwardedHost);
  } catch {
    return false;
  }
}
