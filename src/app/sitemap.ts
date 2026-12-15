import type { MetadataRoute } from "next";

import { isIndexingAllowed } from "@/config/indexing";
import { getAppUrl } from "@/config/site";

/** The public pages that should be listed after launch. Empty until indexing is switched on (src/config/indexing.ts). */
export const SITEMAP_PATHS = ["/", "/signup", "/status", "/privacy", "/terms", "/community-guidelines", "/cookies", "/copyright", "/contact"] as const;

export default function sitemap(): MetadataRoute.Sitemap {
  if (!isIndexingAllowed()) return [];
  const base = getAppUrl();
  return SITEMAP_PATHS.map((path) => ({ url: path === "/" ? base : `${base}${path}`, changeFrequency: path === "/" ? "weekly" : "monthly", priority: path === "/" ? 1 : 0.6 }));
}
