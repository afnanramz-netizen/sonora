import type { NextConfig } from "next";

/**
 * Headers sent with every response.
 *
 * A full Content-Security-Policy is deliberately not set here yet: it needs
 * per-request nonces and the LiveKit / Supabase / music-provider origins, which
 * are not known until those phases land. See docs/SECURITY_PLAN.md.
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
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
