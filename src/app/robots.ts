import type { MetadataRoute } from "next";

import { isIndexingAllowed } from "@/config/indexing";
import { getAppUrl } from "@/config/site";
import { PROTECTED_PREFIXES } from "@/lib/auth/routes";

/**
 * robots.txt. Until the launch is approved (SONORA_ALLOW_INDEXING=true) it asks every crawler to stay away from
 * everything. After launch it allows the public pages, keeps crawlers out of the signed-in area, the API and the
 * password pages, and points to the sitemap.
 */
export default function robots(): MetadataRoute.Robots {
  if (!isIndexingAllowed()) return { rules: [{ userAgent: "*", disallow: "/" }] };
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/api/", "/auth/", "/login", "/forgot-password", "/reset-password", ...PROTECTED_PREFIXES.map((prefix) => `${prefix}/`), ...PROTECTED_PREFIXES],
      },
    ],
    sitemap: `${getAppUrl()}/sitemap.xml`,
  };
}
