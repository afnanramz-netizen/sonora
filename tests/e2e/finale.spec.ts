import { expect, test, type Page } from "@playwright/test";

/**
 * The final scene (redesign Stage 8): the site's footer is the SONORA sound sculpture with a power control that
 * switches it off and on again, the brand's closing words, and the links every footer owes its visitors.
 *
 * The ordinary test browser (Chromium) has no graphics chip, so it shows the picture of the sculpture; so does
 * every page but the home page, where the 3D is only offered. Firefox and WebKit may reach a real chip and draw
 * the 3D on the home page. These tests hold either way: they are about the control, the words and the links.
 * "Reduce motion" is on, so nothing waits on animation.
 */
test.use({ reducedMotion: "reduce" });

const scene = "[data-finale]";

/**
 * Presses the power control where it is on screen, the way a person does. (`locator.click()` first asks the browser
 * to bring the element into view, and that request can move the page by itself: these tests are about whether the
 * page's own code ever moves it.)
 */
async function press(page: Page): Promise<void> {
  const dial = (await page.locator(".finale-dial").boundingBox())!;
  await page.mouse.click(dial.x + dial.width / 2, dial.y + dial.height / 2);
}

async function toScene(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
  await page.locator(scene).scrollIntoViewIfNeeded();
  // The live part of the footer arrives once it is near the screen.
  await page.waitForTimeout(600);
}

test.describe("the final scene", () => {
  test("is the footer of every public page: brand, power control, navigation, legal links, copyright", async ({ page }) => {
    for (const path of ["/privacy", "/status", "/"]) {
      await page.goto(path);
      const footer = page.locator("footer");
      await expect(footer.locator(".finale-wordmark"), path).toHaveText("SONORA");
      await expect(footer, path).toContainText("The Social Sound Universe");
      await expect(footer, path).toContainText("Every room is a world. Every listener is a connection.");
      await expect(footer, path).toContainText("© 2026 SONORA");
      await expect(footer.getByRole("button", { name: "Turn off the sound universe" }), path).toHaveCount(1);
      const explore = footer.getByRole("navigation", { name: "Explore" }).getByRole("link");
      await expect(explore, path).toHaveText(["Home", "Discover", "Rooms", "Friends", "Library"]);
      const legal = await footer.getByRole("navigation", { name: "Legal and help" }).getByRole("link").evaluateAll((links) => links.map((link) => link.getAttribute("href")));
      expect(legal, path).toEqual(["/privacy", "/terms", "/community-guidelines", "/cookies", "/copyright", "/contact"]);
      // SONORA has no social accounts configured: nothing in the footer leaves the site.
      await expect(footer.locator("a[href^='http']"), path).toHaveCount(0);
    }
  });

  test("every link in the footer opens a real page", async ({ page }) => {
    await page.goto("/privacy");
    const hrefs = await page.locator("footer a").evaluateAll((links) => [...new Set(links.map((link) => link.getAttribute("href") ?? ""))]);
    expect(hrefs.length).toBeGreaterThanOrEqual(15);
    for (const href of hrefs) {
      // Signed-in pages answer with the sign-in page; either way the visitor arrives somewhere real.
      const response = await page.request.get(href);
      expect(response.status(), href).toBe(200);
    }
  });

  test("the power control switches the sound universe off and on again, by pointer and by keyboard, and moves nothing else", async ({ page }) => {
    await toScene(page, "/privacy");
    const stage = page.locator(scene);
    const power = page.locator(".finale-power");
    await expect(stage).toHaveAttribute("data-power", "on");
    await expect(page.locator(`${scene} [role=status]`)).toHaveText("");
    const before = { y: await page.evaluate(() => window.scrollY), url: page.url() };

    await press(page);
    await expect(stage).toHaveAttribute("data-power", "off");
    await expect(power).toHaveText("Restore the sound universe");
    await expect(page.locator(`${scene} [role=status]`)).toHaveText("The sound universe is off.");
    // The brand's words and the links are still there to read.
    await expect(page.locator(".finale-closing")).toBeVisible();
    await expect(page.locator("footer").getByRole("link", { name: "Privacy Policy" })).toBeVisible();

    await power.focus();
    await expect(power).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(stage).toHaveAttribute("data-power", "on");
    await expect(power).toHaveText("Turn off the sound universe");
    await page.keyboard.press("Space");
    await expect(stage).toHaveAttribute("data-power", "off");

    // Many presses in a row end in the state last asked for.
    for (let i = 0; i < 9; i++) await press(page);
    await expect(stage).toHaveAttribute("data-power", "on");
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - before.y)).toBeLessThan(2);
    expect(page.url()).toBe(before.url);
  });

  test("the control is large enough for a finger, and nothing is wider than the screen", async ({ page }) => {
    await toScene(page, "/terms");
    const box = (await page.locator(".finale-dial").boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test("reached with the keyboard, the control shows a focus ring", async ({ page, browserName, isMobile }) => {
    test.skip(browserName === "webkit" && isMobile, "iPhone Safari has no Tab navigation without an external keyboard");
    // Safari visits buttons with Option+Tab (see keyboard.spec.ts).
    const tab = browserName === "webkit" ? "Alt+Tab" : "Tab";
    await toScene(page, "/terms");
    const power = page.locator(".finale-power");
    // Step back from the control and forward again, so it is the keyboard that puts the focus on it.
    await power.focus();
    await page.keyboard.press(`Shift+${tab}`);
    await expect(power).not.toBeFocused();
    await page.keyboard.press(tab);
    await expect(power).toBeFocused();
    expect(await page.locator(".finale-dial").evaluate((element) => getComputedStyle(element).outlineStyle)).toBe("solid");
  });

  test("makes no sound: no audio context, no media element, no call to play", async ({ page }) => {
    await page.addInitScript(() => {
      const counts = { contexts: 0, plays: 0 };
      (window as unknown as { __sound: typeof counts }).__sound = counts;
      for (const key of ["AudioContext", "webkitAudioContext"] as const) {
        const Real = (window as unknown as Record<string, (new (...args: unknown[]) => unknown) | undefined>)[key];
        if (!Real) continue;
        (window as unknown as Record<string, unknown>)[key] = function (...args: unknown[]) {
          counts.contexts += 1;
          return new Real(...args);
        };
      }
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        counts.plays += 1;
        return play.call(this);
      };
    });
    await toScene(page, "/");
    const power = page.locator(".finale-power");
    await power.click();
    await power.click();
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => (window as unknown as { __sound: unknown }).__sound)).toEqual({ contexts: 0, plays: 0 });
    await expect(page.locator("footer audio, footer video")).toHaveCount(0);
  });

  test("with less motion asked for, nothing in it is animated", async ({ page }) => {
    await toScene(page, "/privacy");
    for (const selector of [".finale-wordmark", ".finale-dial", ".finale-poster img"]) {
      expect(await page.locator(selector).first().evaluate((element) => parseFloat(getComputedStyle(element).transitionDuration)), selector).toBe(0);
    }
  });

  test("a link to the final scene opens the home page there, and the journey's last stop leads to it", async ({ page }) => {
    await page.goto("/#finale");
    const top = () => page.locator(scene).evaluate((element) => Math.round(element.getBoundingClientRect().top));
    await expect.poll(top, { timeout: 10_000 }).toBeLessThan(8);
    await expect.poll(top).toBeGreaterThan(-8);

    await page.goto("/");
    await page.waitForLoadState("networkidle");
    const onward = page.locator("a.journey-onward");
    await expect(onward).toHaveAttribute("href", "#finale");
    await expect(onward).toHaveText("See where it ends");
    // On a wide screen with 3D the link shows only at the journey's last stop: follow it the way a click would.
    await onward.evaluate((link: HTMLAnchorElement) => link.click());
    await expect.poll(top, { timeout: 10_000 }).toBeLessThan(8);
    await expect.poll(top).toBeGreaterThan(-8);
    expect(page.url()).toMatch(/#finale$/);
  });
});
