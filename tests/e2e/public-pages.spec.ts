import { expect, test, type Page } from "@playwright/test";

import { auditInPage } from "./support/audit-in-page.js";

// The pages fade their text in when they open. A colour read half-way through a fade is not what a visitor
// ends up seeing, so these checks run with "reduce motion" on (the fades are skipped). The reduced-motion
// behaviour itself is tested on its own in reduced-motion.spec.ts.
test.use({ reducedMotion: "reduce" });

/** Every page anyone can open without signing in. */
export const PUBLIC_PAGES = ["/", "/login", "/signup", "/forgot-password", "/status", "/privacy", "/terms", "/community-guidelines", "/cookies", "/copyright", "/contact", "/account-deleted"];

async function open(page: Page, path: string) {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(`error: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`console: ${message.text().slice(0, 160)}`);
  });
  page.on("requestfailed", (request) => problems.push(`failed: ${request.url().slice(0, 100)}`));
  const response = await page.goto(path);
  await settled(page);
  return { response, problems };
}

/**
 * The page is ready to be judged: loaded, hydrated, and the server has finished streaming. While a page streams,
 * the placeholder and the real content are both in the document for a moment (two <main>, repeated ids), which
 * is not what a visitor ends up with.
 */
export async function settled(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.waitForFunction(() => !document.querySelector('div[hidden][id^="S:"], template[id^="B:"]') && document.querySelectorAll("main").length === 1 && document.querySelectorAll("h1").length > 0);
}

/** Switches the theme and waits until the colours have finished changing (they fade over about half a second). */
export async function useTheme(page: Page, theme: "light" | "dark") {
  await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);
  const expected = theme === "light" ? "rgb(243, 247, 250)" : "rgb(8, 14, 19)";
  await page.waitForFunction((colour) => getComputedStyle(document.body).backgroundColor === colour, expected);
  await page.waitForTimeout(250);
}

for (const path of PUBLIC_PAGES) {
  test.describe(path, () => {
    test("loads, says what it is, and logs no errors", async ({ page }) => {
      const { response, problems } = await open(page, path);
      expect(response?.status()).toBe(200);
      expect(await page.title()).not.toBe("");
      expect(await page.locator("html").getAttribute("lang")).toBeTruthy();
      expect(await page.locator("main").count()).toBe(1);
      expect(problems).toEqual([]);
    });

    test("passes the accessibility audit in the dark theme", async ({ page }) => {
      await open(page, path);
      const audit = await page.evaluate(auditInPage);
      expect(audit.names, "controls without an accessible name").toEqual([]);
      expect(audit.images, "pictures without alt").toEqual([]);
      expect(audit.ids, "duplicate ids").toEqual([]);
      expect(audit.headings, "heading levels").toEqual([]);
      expect(audit.landmarks, "landmarks").toEqual([]);
      expect(audit.contrast, "text contrast").toEqual([]);
      expect(audit.controls, "field and control edges").toEqual([]);
      expect(audit.targets, "targets under 24 pixels").toEqual([]);
      expect(audit.counts.interactive).toBeGreaterThan(0);
    });

    test("passes the accessibility audit in the light theme", async ({ page }) => {
      await open(page, path);
      await useTheme(page, "light");
      const audit = await page.evaluate(auditInPage);
      expect(audit.contrast, "text contrast").toEqual([]);
      expect(audit.controls, "field and control edges").toEqual([]);
      expect(audit.names).toEqual([]);
    });

    test("fits the screen: nothing sideways at any width from 320 to 1920 pixels", async ({ page }) => {
      // Resizing re-draws the page, and the home page draws a 3D scene in software on a computer without a graphics chip
      // (GitHub's test computers, a busy laptop). Under load one resize has taken over 30 seconds (Phase 12A), so this
      // test gets the same longer allowance as the keyboard test.
      test.setTimeout(90_000);
      await open(page, path);
      for (const width of [320, 390, 768, 1280, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(150);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, `${width}px wide`).toBeLessThanOrEqual(1);
      }
    });
  });
}
