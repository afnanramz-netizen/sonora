import type { Metadata } from "next";

import { siteConfig } from "@/config/site";

/**
 * Metadata for a page anyone can open: its own title, its canonical address (so search engines and sharing cards
 * agree on ONE address for it) and its sharing card. The site-wide parts (search-engine permission, the sharing
 * image, the name) are in the root layout; a page never says "index" itself, so the one switch in
 * src/config/indexing.ts stays the only way to allow it.
 *
 * `listed: false` marks a page that should never be listed even after launch (sign-in, password pages).
 */
export function publicPage(options: { title: string; path: string; description?: string; listed?: boolean }): Metadata {
  const description = options.description ?? siteConfig.description;
  const alt = `${siteConfig.name}: ${siteConfig.tagline}`;
  return {
    title: options.title,
    description,
    alternates: { canonical: options.path },
    // A page that sets its own sharing card replaces the site-wide one, picture included, so the picture is named again here
    // (the same one src/app/opengraph-image.tsx draws).
    openGraph: {
      type: "website",
      siteName: siteConfig.name,
      title: `${options.title} · ${siteConfig.name}`,
      description,
      url: options.path,
      images: [{ url: "/opengraph-image", width: 1200, height: 630, alt }],
    },
    twitter: { card: "summary_large_image", title: `${options.title} · ${siteConfig.name}`, description, images: [{ url: "/twitter-image", width: 1200, height: 630, alt }] },
    ...(options.listed === false ? { robots: { index: false, follow: false } } : {}),
  };
}
