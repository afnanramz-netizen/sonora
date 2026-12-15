import { expect, test, type Page } from "@playwright/test";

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

test.describe("keyboard use", () => {
  test("the first Tab offers 'Skip to main content', and pressing Enter moves into the page", async ({ page }) => {
    await page.goto("/login");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to main content" });
    await expect(skip).toBeFocused();
    expect((await focusIndicator(page))?.visible).toBe(true);
    await page.keyboard.press("Enter");
    expect(await page.evaluate(() => location.hash)).toBe("#main");
  });

  test("the sign-in form can be completed with the keyboard alone, and every stop shows where you are", async ({ page }) => {
    await page.goto("/login");
    const stops: string[] = [];
    for (let step = 0; step < 20; step += 1) {
      await page.keyboard.press("Tab");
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

  test("a dialog on the home page can be opened and closed by keyboard, and focus returns to where it was", async ({ page }) => {
    test.setTimeout(90_000); // the home page draws a 3D scene in software here, which makes every key press slow
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    const open = page.getByRole("button", { name: "Create a Room" }).first();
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
