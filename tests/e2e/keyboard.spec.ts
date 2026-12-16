import { expect, test, type Page } from "@playwright/test";

/**
 * The key that moves to the NEXT thing. Safari's default is different: Tab visits only text fields, and Option+Tab visits links and
 * buttons too (a setting, "Press Tab to highlight each item", changes it). Playwright's WebKit behaves the same, so in WebKit these tests
 * press Option+Tab, which is what a Safari keyboard user who wants to reach every control does.
 */
const nextKey = (browserName: string) => (browserName === "webkit" ? "Alt+Tab" : "Tab");

/** What the person focusing with the keyboard would see: is there a visible focus indicator? */
async function focusIndicator(page: Page) {
  return page.evaluate(() => {
    // A focus ring that fades in is judged once it has finished fading in.
    for (const animation of document.getAnimations()) if (animation.constructor.name === "CSSTransition") animation.finish();
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return null;
    const style = getComputedStyle(el);
    const outline = parseFloat(style.outlineWidth) > 0 && style.outlineStyle !== "none";
    const shadow = style.boxShadow !== "none";
    // A field inside a box that lights up when focused counts too.
    const wrapper = el.closest(".glass, [class*='focus-within']");
    const wrapperStyle = wrapper ? getComputedStyle(wrapper) : null;
    const wrapperLit = wrapperStyle ? wrapperStyle.boxShadow.includes("rgb") && wrapper!.matches(":focus-within") : false;
    return {
      tag: el.tagName.toLowerCase(),
      name: (el.getAttribute("aria-label") || (el as HTMLInputElement).placeholder || el.innerText || "").trim().slice(0, 30),
      visible: outline || shadow || wrapperLit,
    };
  });
}

/**
 * The sign-in page arrives in two steps: first a "loading" screen with nothing to focus, then the form in its place.
 * A Tab pressed while the loading screen is still up has nowhere to go and the focus leaves the page. On a busy
 * computer the form can arrive after the network has gone quiet, so the tests wait for the form itself before the
 * first key. (Found in redesign Stage 9: this is why these tests failed now and then when many ran at once.)
 */
async function formIsThere(page: Page) {
  await expect(page.getByPlaceholder("you@example.com")).toBeVisible();
}

test.describe("keyboard use", () => {
  // Safari on an iPhone has no Tab key navigation without an external keyboard, so walking the form by Tab is not a thing a phone user does.
  test.beforeEach(({ browserName, isMobile }) => {
    test.skip(browserName === "webkit" && isMobile, "iPhone Safari has no Tab navigation without an external keyboard");
  });

  test("the first Tab offers 'Skip to main content', and pressing Enter moves into the page", async ({ page, browserName }) => {
    await page.goto("/login");
    await page.waitForLoadState("networkidle"); // WebKit can lose the first keys while the page is still starting up
    await formIsThere(page);
    await page.keyboard.press(nextKey(browserName));
    const skip = page.getByRole("link", { name: "Skip to main content" });
    await expect(skip).toBeFocused();
    expect((await focusIndicator(page))?.visible).toBe(true);
    await page.keyboard.press("Enter");
    expect(await page.evaluate(() => location.hash)).toBe("#main");
  });

  test("the sign-in form can be completed with the keyboard alone, and every stop shows where you are", async ({ page, browserName }) => {
    // The sign-in page draws a 3D accent in software here, which makes every key press slow: on GitHub's computers this
    // test took 24 s when it passed and ran past the usual 30 s when it failed.
    test.setTimeout(90_000);
    await page.goto("/login");
    await page.waitForLoadState("networkidle"); // WebKit can lose the first keys while the page is still starting up
    await formIsThere(page);
    const stops: string[] = [];
    for (let step = 0; step < 20; step += 1) {
      await page.keyboard.press(nextKey(browserName));
      const indicator = await focusIndicator(page);
      if (!indicator) break; // past the last control: focus has left the page (to the browser's own bar)
      expect(indicator.visible, `no focus indicator on ${indicator.tag} "${indicator.name}"`).toBe(true);
      stops.push(`${indicator.tag}:${indicator.name}`);
    }
    expect(stops.length, "the form has at least ten stops").toBeGreaterThanOrEqual(10);
    const flat = stops.join(" | ");
    for (const wanted of ["input:you@example.com", "input:Your password", "button:Sign in", "a:Forgot password?"]) expect(flat).toContain(wanted);
    // Email comes before password, and the sign-in button after both.
    expect(flat.indexOf("you@example.com")).toBeLessThan(flat.indexOf("Your password"));
    expect(flat.indexOf("Your password")).toBeLessThan(flat.indexOf("button:Sign in"));
  });

  test("submitting an empty sign-in form says what is wrong, next to the field, and tells screen readers", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    const email = page.getByPlaceholder("you@example.com");
    await expect(email).toHaveAttribute("aria-invalid", "true");
    const describedBy = await email.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    const message = page.locator(`#${describedBy}`);
    await expect(message).toBeVisible();
    await expect(message).toHaveAttribute("role", "alert");
    expect((await message.innerText()).trim().length).toBeGreaterThan(3);
  });

  test("the password can be shown and hidden with the keyboard, and the button says which", async ({ page }) => {
    await page.goto("/login");
    const field = page.getByPlaceholder("Your password");
    await expect(field).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Show password" }).focus();
    await page.keyboard.press("Enter");
    await expect(field).toHaveAttribute("type", "text");
    await expect(page.getByRole("button", { name: "Hide password" })).toBeVisible();
  });

  test("a dialog on the home page (the menu on a narrow window) can be opened and closed by keyboard, and focus returns to where it was", async ({ page }) => {
    test.setTimeout(90_000); // the home page draws a 3D scene in software here, which makes every key press slow
    // The home page has no other pop-up for a visitor; the menu drawer is one, and it is shown below the large-screen width.
    await page.setViewportSize({ width: 800, height: 900 });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    const open = page.getByRole("button", { name: "Open menu" });
    await open.focus();
    await page.keyboard.press("Enter");
    const dialog = page.locator("dialog[open]");
    await expect(dialog).toBeVisible();
    expect(await page.evaluate(() => !!document.querySelector("dialog[open]")?.contains(document.activeElement))).toBe(true);
    // Tabbing round never reaches the page behind the dialog (it may pass through the browser's own bar).
    for (let step = 0; step < 25; step += 1) {
      await page.keyboard.press("Tab");
      const where = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return "browser";
        return document.querySelector("dialog[open]")?.contains(el) ? "dialog" : "page behind";
      });
      expect(where, `tab ${step + 1}`).not.toBe("page behind");
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(open).toBeFocused();
  });
});
