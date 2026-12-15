import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { isIndexingAllowed } from "@/config/indexing";
import { PROTECTED_PREFIXES } from "@/lib/auth/routes";
import { publicPage } from "@/lib/seo/metadata";

import manifest from "../../src/app/manifest";
import { SITEMAP_PATHS } from "../../src/app/sitemap";

/**
 * Loads robots.ts and sitemap.ts the way a host would run them: with SONORA_ALLOW_INDEXING and NEXT_PUBLIC_APP_URL set
 * before the files are read (the site address is read once, when its file is first loaded).
 */
async function loadWith(values: Record<string, string | undefined>) {
  vi.resetModules();
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) vi.stubEnv(name, undefined as unknown as string);
    else vi.stubEnv(name, value);
  }
  const [robotsModule, sitemapModule] = await Promise.all([import("../../src/app/robots"), import("../../src/app/sitemap")]);
  return { robots: robotsModule.default, sitemap: sitemapModule.default };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("isIndexingAllowed", () => {
  it("is on only for exactly 'true'", () => {
    expect(isIndexingAllowed({ SONORA_ALLOW_INDEXING: "true" })).toBe(true);
    expect(isIndexingAllowed({ SONORA_ALLOW_INDEXING: " true " })).toBe(true);
    for (const value of [undefined, "", "false", "TRUE", "1", "yes", "on"]) {
      expect(isIndexingAllowed({ SONORA_ALLOW_INDEXING: value })).toBe(false);
    }
  });
});

describe("robots.txt and the sitemap before launch (indexing off)", () => {
  it("asks every crawler to stay away from everything, and lists nothing", async () => {
    const { robots, sitemap } = await loadWith({ SONORA_ALLOW_INDEXING: undefined, NEXT_PUBLIC_APP_URL: "https://sonora.example" });
    expect(robots()).toEqual({ rules: [{ userAgent: "*", disallow: "/" }] });
    expect(sitemap()).toEqual([]);
  });

  it("stays off for anything but exactly 'true'", async () => {
    const { robots, sitemap } = await loadWith({ SONORA_ALLOW_INDEXING: "yes", NEXT_PUBLIC_APP_URL: "https://sonora.example" });
    expect(robots()).toEqual({ rules: [{ userAgent: "*", disallow: "/" }] });
    expect(sitemap()).toEqual([]);
  });
});

describe("robots.txt and the sitemap after launch (indexing on)", () => {
  it("allows the public pages, keeps crawlers out of private ones, and points to the sitemap", async () => {
    const { robots } = await loadWith({ SONORA_ALLOW_INDEXING: "true", NEXT_PUBLIC_APP_URL: "https://sonora.example" });
    const result = robots();
    const rule = Array.isArray(result.rules) ? result.rules[0]! : result.rules;
    expect(rule.allow).toBe("/");
    const disallowed = (Array.isArray(rule.disallow) ? rule.disallow : [rule.disallow]) as string[];
    expect(disallowed).toEqual(expect.arrayContaining(["/api/", "/auth/", "/login", "/forgot-password", "/reset-password"]));
    // Every signed-in page prefix is kept out, with and without a trailing path.
    for (const prefix of PROTECTED_PREFIXES) expect(disallowed).toEqual(expect.arrayContaining([prefix, `${prefix}/`]));
    expect(result.sitemap).toBe("https://sonora.example/sitemap.xml");
  });

  it("lists only public pages, with full addresses and no signed-in page", async () => {
    const { sitemap } = await loadWith({ SONORA_ALLOW_INDEXING: "true", NEXT_PUBLIC_APP_URL: "https://sonora.example" });
    expect(sitemap().map((entry) => entry.url)).toEqual([
      "https://sonora.example",
      "https://sonora.example/signup",
      "https://sonora.example/status",
      ...["privacy", "terms", "community-guidelines", "cookies", "copyright", "contact"].map((slug) => `https://sonora.example/${slug}`),
    ]);
    for (const path of SITEMAP_PATHS as readonly string[]) {
      expect(PROTECTED_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))).toBe(false);
      expect(["/login", "/forgot-password", "/reset-password"]).not.toContain(path);
    }
  });
});

describe("publicPage", () => {
  it("sets the canonical address and the sharing card, and never says 'index' itself", () => {
    const metadata = publicPage({ title: "Build status", path: "/status" });
    expect(metadata.alternates?.canonical).toBe("/status");
    expect(metadata.title).toBe("Build status");
    expect(metadata.twitter).toMatchObject({ card: "summary_large_image" });
    expect(metadata.robots).toBeUndefined();
  });

  it("names the sharing picture again, because a page's own card replaces the site-wide one", () => {
    const metadata = publicPage({ title: "Build status", path: "/status" });
    expect(metadata.openGraph).toMatchObject({ images: [{ url: "/opengraph-image", width: 1200, height: 630 }] });
    expect(metadata.twitter).toMatchObject({ images: [{ url: "/twitter-image", width: 1200, height: 630 }] });
  });

  it("marks sign-in and password pages as never listed", () => {
    expect(publicPage({ title: "Sign in", path: "/login", listed: false }).robots).toEqual({ index: false, follow: false });
  });
});

describe("the layout and the web manifest", () => {
  it("the root layout reads the one indexing switch, not a hard-coded value", () => {
    const layout = readFileSync(join(process.cwd(), "src/app/layout.tsx"), "utf8");
    expect(layout).toContain("isIndexingAllowed()");
    expect(layout).not.toMatch(/robots:\s*\{\s*index:\s*true/);
  });

  it("sign-in and password pages are marked 'never listed' on their own, so they stay out of search even after indexing is switched on", () => {
    for (const page of ["login", "forgot-password", "reset-password"]) {
      const source = readFileSync(join(process.cwd(), `src/app/(auth)/${page}/page.tsx`), "utf8");
      expect(source, page).toMatch(new RegExp(`path: "/${page}", listed: false`));
    }
    // The sign-up page and the status page are the public ones the sitemap lists.
    for (const page of ["(auth)/signup", "(marketing)/status"]) {
      expect(readFileSync(join(process.cwd(), `src/app/${page}/page.tsx`), "utf8"), page).not.toContain("listed: false");
    }
  });

  it("the manifest names the app and points at icon files that exist", () => {
    const result = manifest();
    expect(result.name).toBe("SONORA");
    expect(result.display).toBe("standalone");
    for (const icon of result.icons ?? []) {
      expect(() => readFileSync(join(process.cwd(), "public", icon.src))).not.toThrow();
    }
    expect((result.icons ?? []).some((icon) => icon.purpose === "maskable")).toBe(true);
  });

  it("the icon files exist", () => {
    for (const file of ["src/app/icon.svg", "src/app/favicon.ico", "src/app/apple-icon.png"]) {
      expect(readFileSync(join(process.cwd(), file)).length).toBeGreaterThan(100);
    }
  });
});
