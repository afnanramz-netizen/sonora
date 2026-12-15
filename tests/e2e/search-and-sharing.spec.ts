import { expect, test } from "@playwright/test";

/**
 * Search-engine and sharing basics (Phase 12A), checked on the BUILT site the way a crawler or a chat app sees it. The build
 * these tests run against has indexing switched OFF (SONORA_ALLOW_INDEXING is not set), which is the right state until the
 * launch is approved: every page says "noindex" and robots.txt disallows everything. The rules for what indexing ON looks
 * like are unit tested in tests/unit/seo.test.ts, because switching it on needs a different build.
 */
test.describe("search engines and sharing", () => {
  test("robots.txt asks crawlers to stay away from everything, and the sitemap lists nothing", async ({ request }) => {
    const robots = await request.get("/robots.txt");
    expect(robots.status()).toBe(200);
    const text = await robots.text();
    expect(text).toContain("User-Agent: *");
    expect(text).toContain("Disallow: /");
    expect(text).not.toContain("Allow: /");
    expect(text).not.toContain("Sitemap:");

    const sitemap = await request.get("/sitemap.xml");
    expect(sitemap.status()).toBe(200);
    expect(await sitemap.text()).not.toContain("<loc>");
  });

  for (const path of ["/", "/login", "/signup", "/forgot-password", "/status", "/privacy", "/terms", "/community-guidelines", "/cookies", "/copyright", "/contact", "/account-deleted"]) {
    test(`${path} says noindex, has a title and description, and names the sharing picture`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
      expect((await page.title()).length).toBeGreaterThan(5);
      // /status describes itself; every other page uses the site-wide sentence.
      const own: Record<string, RegExp> = { "/status": /what works in SONORA today/i, "/privacy": /collects about you/i, "/terms": /rules for using/i, "/community-guidelines": /how to behave/i, "/cookies": /keeps in your browser/i, "/copyright": /where the music comes from/i, "/contact": /how to reach a person/i };
      await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", own[path] ?? /listening rooms/i);
      await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /\/opengraph-image/);
      await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
    });
  }

  test("pages with their own address name it as the canonical one", async ({ page }) => {
    for (const path of ["/status", "/signup", "/login", "/privacy", "/terms", "/contact"]) {
      await page.goto(path);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`${path}$`));
    }
  });

  test("the sharing picture is a real 1200 by 630 PNG", async ({ request }) => {
    const response = await request.get("/opengraph-image");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("image/png");
    const body = await response.body();
    expect(body.subarray(1, 4).toString()).toBe("PNG");
    expect(body.readUInt32BE(16)).toBe(1200);
    expect(body.readUInt32BE(20)).toBe(630);
  });

  test("the icons and the web app manifest exist and agree", async ({ request }) => {
    for (const path of ["/favicon.ico", "/icon.svg", "/apple-icon.png"]) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
      expect((await response.body()).length, path).toBeGreaterThan(100);
    }
    const manifest = await (await request.get("/manifest.webmanifest")).json();
    expect(manifest.name).toBe("SONORA");
    for (const icon of manifest.icons as { src: string; sizes: string }[]) {
      const response = await request.get(icon.src);
      expect(response.status(), icon.src).toBe(200);
      const body = await response.body();
      const [width] = icon.sizes.split("x").map(Number);
      expect(body.readUInt32BE(16), icon.src).toBe(width);
    }
  });

  test("the footer no longer says what is not true", async ({ page }) => {
    await page.goto("/");
    const footer = page.locator("footer");
    await expect(footer).toContainText("early access");
    await expect(footer).not.toContainText("no music or voice is streamed");
    await expect(footer).not.toContainText("SONORA preview");
    await expect(footer).not.toContainText("Dashboard preview");
  });
});
