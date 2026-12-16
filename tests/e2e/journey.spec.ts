import { expect, test, type Page } from "@playwright/test";

/**
 * The camera journey on the home page (redesign Stage 7): seven stations in one world, driven by the page's own
 * scrolling on a wide screen, chosen by a tap on a phone, and an ordinary list of links wherever there is no 3D.
 *
 * The ordinary test browser (Chromium) has no graphics chip, so it starts with the still picture and the plain
 * list; asking for 3D draws it with the processor. Firefox and WebKit may reach a real chip and draw the 3D
 * straight away. Both ways are allowed for, as in universe.spec.ts. "Reduce motion" is on, so the camera stands at
 * a station instead of flying and the tests do not wait on animation.
 */
test.use({ reducedMotion: "reduce" });

const root = "[data-universe-root]";
const stage = "[data-universe-state]";
const LINKS = ["/rooms", "/discover", "/friends", "/library", "/rooms", "#journey-start"];
const TITLES = ["Listening rooms", "Discover", "Friends", "Your library", "Listening together", "One universe"];

/** Waits until the page has decided how the journey is shown here (it changes once if there is no 3D). */
async function settled(page: Page): Promise<string> {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  return (await page.locator(root).getAttribute("data-journey")) ?? "";
}

async function view3D(page: Page): Promise<void> {
  const ask = page.getByRole("button", { name: "View in 3D" });
  if (await ask.count()) await ask.click();
  await expect(page.locator(stage)).toHaveAttribute("data-universe-state", "3d", { timeout: 90_000 });
}

test.describe("the journey", () => {
  test("every station has its words and a real link, however the journey is shown", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const mode = await settled(page);
    expect(["scroll", "select", "list"]).toContain(mode);
    for (const [i, href] of LINKS.entries()) {
      const words = page.locator(`[data-station-words="${i + 1}"]`);
      // On a wide screen with 3D only the current station's words are shown, so these are found as elements, not by role.
      await expect(words.locator("h2")).toHaveText(TITLES[i]!);
      // The closing station has a second link, on to the final scene: its first is the one in the list above.
      await expect(words.locator("a").first()).toHaveAttribute("href", href);
      // Without the scroll journey the stations are a plain list: every one of them can be read at once.
      if (mode !== "scroll") await expect(words).toBeVisible();
    }
    // The three signed-in places say that the 3D is an illustration, not the visitor's own page.
    for (const station of [2, 3, 4]) await expect(page.locator(`[data-station-words="${station}"]`)).toContainText("is an illustration");
    // Scrolling through never joins a room: the listening station leads to the list of rooms.
    await expect(page.locator('[data-station-words="5"]')).toContainText("Nothing joins by itself");
    expect(errors).toEqual([]);
  });

  test("without 3D the home page is an ordinary page: nothing stays stuck and it is not made taller", async ({ page, browserName, isMobile }) => {
    test.skip(browserName !== "chromium" && !isMobile, "this browser may draw the 3D at once");
    const mode = await settled(page);
    expect(mode).toBe(isMobile ? "select" : "list");
    const layout = await page.evaluate(() => ({
      frame: getComputedStyle(document.querySelector(".journey-frame")!).position,
      rail: getComputedStyle(document.querySelector(".journey-rail")!).display,
      journey: document.querySelector("[data-universe-root]")!.getBoundingClientRect().height,
      screen: window.innerHeight,
      sideways: document.documentElement.scrollWidth - window.innerWidth,
    }));
    expect(layout.frame).not.toBe("sticky");
    expect(layout.rail).toBe("none");
    expect(layout.sideways).toBe(0);
    // The hero and six cards, not seven screens of scrolling.
    expect(layout.journey).toBeLessThan(layout.screen * 4);
    await expect(page.locator(`${stage} canvas`)).toHaveCount(0);
    // The page scrolls like any other (mobile WebKit has no mouse wheel to test with: there the page is moved directly).
    if (isMobile) await page.evaluate(() => window.scrollTo(0, 900));
    else await page.mouse.wheel(0, 900);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(600);
  });

  test("a link to a station opens the page at that place", async ({ page }) => {
    await page.goto("/#journey-friends");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1500);
    const words = page.locator('[data-station-words="3"]');
    await expect(words).toBeVisible();
    await expect(words).toBeInViewport();
    await expect(words.getByRole("link", { name: "Open Friends" })).toHaveAttribute("href", "/friends");
    // Where the journey is scroll-driven, the page is at that station.
    if ((await page.locator(root).getAttribute("data-journey")) === "scroll") await expect(page.locator(root)).toHaveAttribute("data-station", "3");
  });

  test("on a wide screen with 3D, the journey's list moves between stations and the address and Back follow", async ({ page, isMobile }) => {
    test.skip(isMobile, "a phone chooses places by tapping (next test)");
    test.setTimeout(180_000); // drawn with the processor here
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await settled(page);
    await view3D(page);
    await expect(page.locator(root)).toHaveAttribute("data-journey", "scroll");
    await expect(page.locator(root)).toHaveAttribute("data-station", "0");
    const rail = page.getByRole("navigation", { name: "Journey through the universe" });
    await expect(rail.getByRole("link")).toHaveCount(8);
    await expect(rail.locator('[aria-current="step"]')).toHaveText("Universe");

    await rail.getByRole("link", { name: "Friends", exact: true }).click();
    await expect(page.locator(root)).toHaveAttribute("data-station", "3");
    await expect(page).toHaveURL(/#journey-friends$/);
    await expect(rail.locator('[aria-current="step"]')).toHaveText("Friends");
    await expect(page.locator('[data-station-words="3"]')).toBeVisible();
    await expect(page.locator('[data-station-words="2"]')).toBeHidden();
    // The entrance's own headline has stepped aside, and is out of the keyboard's way.
    await expect(page.getByRole("heading", { level: 1 })).toBeHidden();
    // The camera stands at the station (reduce motion): never part of the way.
    await expect(page.locator(stage)).toHaveAttribute("data-journey-at", "3.00");

    await rail.getByRole("link", { name: "Library", exact: true }).click();
    await expect(page.locator(root)).toHaveAttribute("data-station", "4");
    await page.goBack();
    await expect(page.locator(root)).toHaveAttribute("data-station", "3");
    await expect(page).toHaveURL(/#journey-friends$/);

    // The keyboard works the same list, and the way out is one step.
    await rail.getByRole("link", { name: "Rooms", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(root)).toHaveAttribute("data-station", "1");
    await rail.getByRole("link", { name: "Skip the journey" }).click();
    await expect.poll(() => page.locator(root).evaluate((element) => Math.round(element.getBoundingClientRect().bottom))).toBeLessThan(120);
    // Scrolling is the browser's own: the page can still be scrolled back up into the journey.
    await page.mouse.wheel(0, -1500);
    await expect.poll(() => page.locator(root).evaluate((element) => Math.round(element.getBoundingClientRect().bottom))).toBeGreaterThan(600);
    expect(errors).toEqual([]);
  });

  test("on a phone with 3D asked for, tapping a place moves the view and leaves the page where it is", async ({ page, isMobile }) => {
    test.skip(!isMobile, "wide screens travel by scrolling (previous test)");
    test.setTimeout(180_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    expect(await settled(page)).toBe("select");
    // Until 3D is asked for there is nothing to move: no buttons for it.
    await expect(page.getByRole("group", { name: "Move the 3D view to a place" })).toHaveCount(0);
    await view3D(page);
    const places = page.getByRole("group", { name: "Move the 3D view to a place" });
    await expect(places.getByRole("button")).toHaveCount(7);
    const before = await page.evaluate(() => window.scrollY);
    await places.getByRole("button", { name: "Friends" }).tap();
    await expect(page.locator(root)).toHaveAttribute("data-station", "3");
    await expect(places.getByRole("button", { name: "Friends" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(stage)).toHaveAttribute("data-journey-at", "3.00");
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThan(4);
    await places.getByRole("button", { name: "Universe" }).tap();
    await expect(page.locator(root)).toHaveAttribute("data-station", "0");
    expect(errors).toEqual([]);
  });
});
