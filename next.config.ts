import type { NextConfig } from "next";

import { buildContentSecurityPolicy } from "./src/lib/security/csp";

/**
 * Headers sent with every response.
 *
 * The Content-Security-Policy is sent in REPORT-ONLY mode (Phase 11): browsers
 * report what it would block (to /api/v1/csp-report) and block nothing, until the
 * reports are clean and it is enforced (Phase 12). It is not sent while developing,
 * where Next.js's own tooling would drown the reports. See src/lib/security/csp.ts
 * and docs/SECURITY_PLAN.md.
 *
 * Permissions-Policy already allows the microphone and screen capture for our
 * own origin only, because voice and screen sharing are core features.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  {
    key: "Permissions-Policy",
    value:
      "camera=(), microphone=(self), display-capture=(self), geolocation=(), payment=()",
  },
];

const nextConfig: NextConfig = {
  // Dynamic by default, opt in to caching with "use cache". Both flags are the
  // defaults of the current create-next-app starter.
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // Development only. Spotify accepts a local sign-in address only as
  // 127.0.0.1 (never "localhost"), so SONORA must also work when opened there.
  // Without this, Next.js refuses to run the page's scripts on 127.0.0.1 and the
  // page loads but does nothing. Has no effect on the built or deployed site.
  allowedDevOrigins: ["127.0.0.1"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    const headers = [...securityHeaders];
    if (process.env.NODE_ENV !== "development") {
      headers.push({
        key: "Content-Security-Policy-Report-Only",
        value: buildContentSecurityPolicy({ supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL }),
      });
    }
    return [{ source: "/:path*", headers }];
  },
};

export default nextConfig;
