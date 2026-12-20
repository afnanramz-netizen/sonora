import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from "next/constants";

import environments from "./config/environments.json";
import { assertBuildEnvironment, warnDevelopmentEnvironment } from "./config/environment-check";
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
 * Permissions-Policy already allows the microphone, camera and screen capture for
 * our own origin only, because calls and screen sharing are core features.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  // Browsers that have reached SONORA over https once keep using https for two years. (Vercel sends this for its own
  // addresses already; saying it here covers a domain of your own too. A browser ignores it on plain-http localhost.)
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  {
    key: "Permissions-Policy",
    value:
      "camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=()",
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

/**
 * Next.js calls this with the phase it is in. At the start of `next build` the environment check runs (Phase 12A):
 * a production or preview build with wrong settings STOPS here with a plain-language list of what to fix, instead of
 * being published half-working. `next dev` only warns (for example when this copy is connected to the production
 * database). See config/environment-check.ts and docs/ENVIRONMENTS.md.
 */
export default function config(phase: string): NextConfig {
  // Next.js loads this file again in each of its worker processes; the marker keeps the check (and its printout) to once.
  if (!process.env.SONORA_ENV_CHECKED) {
    if (phase === PHASE_PRODUCTION_BUILD) assertBuildEnvironment(process.env, environments.production);
    if (phase === PHASE_DEVELOPMENT_SERVER) warnDevelopmentEnvironment(process.env, environments.production);
    if (phase === PHASE_PRODUCTION_BUILD || phase === PHASE_DEVELOPMENT_SERVER) process.env.SONORA_ENV_CHECKED = "1";
  }
  return nextConfig;
}
