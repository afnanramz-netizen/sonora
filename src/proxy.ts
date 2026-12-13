import type { NextRequest } from "next/server";

import { updateSession } from "@/lib/supabase/proxy";

/**
 * Next.js 16 calls this file "proxy" (it was called "middleware" before). It
 * runs before every matching request. All the logic lives in
 * src/lib/supabase/proxy.ts; this file only connects it.
 */
export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  // Everything except Next's own static files and common image/font files.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?|glb|gltf|hdr|mp3|txt|xml)$).*)",
  ],
};
