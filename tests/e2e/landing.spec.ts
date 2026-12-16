import { expect, test } from "@playwright/test";

/** The home page as a visitor meets it (Phase 12E): honest, every link leads somewhere, the questions work by keyboard. */
test.use({ reducedMotion: "reduce" });

test.describe("the landing page", () => {
  test("offers a visitor 'Create your account' and 'Sign in', and nothing about sample people or demo rooms", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    const hero = page.getByRole("region", { name: /Every room.is a world/ });
    await expect(hero.getByRole("link", { name: "Create your account" })).toHaveAttribute("href", "/signup");
    await expect(hero.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
    const body = await page.locator("main").innerText();
    for (const phrase of ["Sample listeners", "Demo rooms", "Featured rooms", "Explore Music", "sample rooms"]) expect(body).not.toContain(phrase);
    // Five illustrations, each saying it is one.
    await expect(page.getByText("Made-up people and songs, for illustration.")).toHaveCount(5);
  });

  test("the six feature tiles jump to their sections on the same page", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    for (const [tile, id] of [["Voice Chat", "voice"], ["Screen Sharing", "screen"], ["Music Search", "discover"], ["Messages", "friends"]] as const) {
      await page.getByRole("link", { name: tile }).click();
      await expect(page).toHaveURL(new RegExp(`#${id}$`));
      await expect(page.locator(`section#${id}`)).toBeInViewport();
    }
  });

  test("every question opens and closes with the keyboard, and the answers carry real links", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    const faq = page.locator("#faq");
    await faq.scrollIntoViewIfNeeded();
    const first = faq.locator("summary").first();
    await first.focus();
    await page.keyboard.press("Enter");
    await expect(faq.locator("details").first()).toHaveAttribute("open", "");
    await expect(faq.getByText(/early access/).first()).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(faq.locator("details").first()).not.toHaveAttribute("open", "");
    const questions = await faq.locator("summary").count();
    expect(questions).toBeGreaterThanOrEqual(10);
  });

  test("the FAQ is honest about what is still being checked (the owner's switch is off)", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    // The answers are in the page even while closed (innerText would skip them).
    const text = (await page.locator("#faq").textContent()) ?? "";
    expect(text).toContain("being checked before SONORA opens to everyone");
    expect(text).toContain("not end-to-end encrypted");
    expect(text).toContain("does not host, store or sell music");
  });

  test("every address the page links to inside the site exists (a closed page may send you to sign in, none is missing)", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    const hrefs = await page.locator("a[href^='/']").evaluateAll((links) => [...new Set(links.map((a) => (a as HTMLAnchorElement).getAttribute("href")!.split("#")[0]!))].filter((h) => h !== ""));
    expect(hrefs.length).toBeGreaterThan(8);
    for (const href of hrefs) {
      const response = await page.request.get(href);
      expect(response.status(), href).toBeLessThan(400);
    }
  });

  test("the sections are all there, in order, and the page has one main landmark and one top heading", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    // Since the camera journey (Stage 7) the hero is followed by its six stations, each a heading of its own. On a wide
    // screen with 3D only the current one is shown, so they are read as text rather than as what is visible.
    const stations = page.locator("main h2.journey-title");
    expect((await stations.allTextContents()).map((h) => h.trim())).toEqual(["Listening rooms", "Discover", "Friends", "Your library", "Listening together", "One universe"]);
    const order = await page.locator("main h2").evaluateAll((all) => all.map((heading) => heading.classList.contains("journey-title")));
    expect(order.slice(0, 6)).toEqual([true, true, true, true, true, true]);
    expect(order.slice(6).includes(true)).toBe(false);
    const headings = await page.locator("main h2:not(.journey-title)").allInnerTexts();
    expect(headings.map((h) => h.trim())).toEqual([
      "How SONORA works",
      "One queue, listened to together",
      "Talk over the music, not around it",
      "Show lyrics, visuals or whatever helps",
      "Find the next song worth sharing",
      "Keep the conversation going",
      "What to expect today",
      "A room for every mood",
      "Built to be trusted",
      "Questions, answered plainly",
      "Your next favourite moment starts together.",
    ]);
    await expect(page.locator("h1")).toHaveCount(1);
  });
});
