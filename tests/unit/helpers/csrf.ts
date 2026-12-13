import { isSameOriginRequest } from "@/lib/auth/csrf";

/** Builds a Headers object from a plain record and runs the same-origin check. */
export function csrfSafe(headers: Record<string, string>, host: string): boolean {
  return isSameOriginRequest(new Headers(headers), host);
}
