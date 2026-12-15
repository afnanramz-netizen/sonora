import { expect, test } from "@playwright/test";

test.describe("reduced motion", () => {
  test("with 'reduce motion' on, nothing keeps animating on the home page", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(800);
    const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && (a.effect?.getComputedTiming().iterations ?? 1) === Infinity).length);
    expect(running, "endless animations still running").toBe(0);
    const html = await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior);
    expect(html).toBe("auto");
    await context.close();
  });

  test("with the preference off the same page does animate (so the test above proves something)", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "no-preference" });
    const page = await context.newPage();
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(800);
    const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length);
    expect(running).toBeGreaterThan(0);
    await context.close();
  });
});
