import { expect, test } from "@playwright/test";

/**
 * The 3D universe on the home page (redesign Stage 2). The ordinary test browser (Chromium) has no graphics
 * chip, which is itself a case that matters: such a visitor must get the still picture at once, and may ask for
 * the 3D. Firefox and WebKit may reach a real chip, and then draw the 3D straight away, so both ways are allowed.
 */
test.use({ reducedMotion: "reduce" });

const stage = "[data-universe-state]";

test.describe("the universe", () => {
  test("names its three rooms in text, says they are examples, and has a still picture", async ({ page, browserName }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    await page.waitForLoadState("networkidle");

    const rooms = page.getByRole("list", { name: "Example rooms" }).getByRole("listitem");
    await expect(rooms).toHaveCount(3);
    for (const [i, name] of ["Midnight Sessions", "Acoustic Lounge", "Electronic Pulse"].entries()) {
      await expect(rooms.nth(i)).toContainText(name);
      await expect(rooms.nth(i)).toContainText("Example room");
    }
    await expect(page.getByText("figures and covers are placeholders, not real people or music")).toBeVisible();
    await expect(page.getByRole("img", { name: /Three example listening rooms/ })).toBeVisible();

    if (browserName === "chromium") {
      await expect(page.locator(stage)).toHaveAttribute("data-universe-state", "still");
      await expect(page.locator(`${stage} canvas`)).toHaveCount(0);
    }
    const loaded = await page.locator(`${stage} img`).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 500);
    expect(loaded).toBe(true);
    expect(errors).toEqual([]);
  });

  test("draws the 3D, and draws it again after leaving the page and coming back", async ({ page }) => {
    test.setTimeout(180_000); // drawn with the processor here
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    const ask = page.getByRole("button", { name: "View in 3D" });
    if (await ask.count()) await ask.click();
    await expect(page.locator(stage)).toHaveAttribute("data-universe-state", "3d", { timeout: 90_000 });
    await expect(page.locator(`${stage} canvas`)).toHaveCount(1);

    // Client-side navigation keeps the home page hidden rather than destroying it.
    await page.getByRole("region", { name: /Every room.is a world/ }).getByRole("link", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/login$/, { timeout: 30_000 });
    await expect(page.locator(`${stage} canvas`)).toHaveCount(0);
    await page.goBack();
    await expect(page.locator(stage)).toHaveAttribute("data-universe-state", "3d", { timeout: 90_000 });
    await expect(page.locator(`${stage} canvas`)).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test("opens a room from its button, by keyboard too, and closes it again", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    const button = page.getByRole("list", { name: "Example rooms" }).getByRole("button", { name: /Electronic Pulse/ });
    await button.focus();
    await page.keyboard.press("Enter");
    const panel = page.getByRole("region", { name: "Electronic Pulse" });
    await expect(panel).toBeVisible();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expect(panel).toContainText("Nobody is here");
    await expect(panel.getByRole("button", { name: /Listener place/ })).toHaveCount(8);
    await expect(panel.getByRole("link", { name: "Find a room to join" })).toHaveAttribute("href", "/rooms");
    await expect(panel.getByRole("link", { name: "Discover music" })).toHaveAttribute("href", "/discover");
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(button).toBeFocused();
  });

  test("keeps the system pointer for touch and for reduced motion", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await page.mouse.move(200, 300);
    await expect(page.locator(".u-cursor")).toHaveCount(0);
    await expect(page.locator("html")).not.toHaveAttribute("data-universe-cursor", "on");
  });
});
