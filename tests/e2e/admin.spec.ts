import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

/**
 * The Control Room as a stranger meets it. Nothing is submitted: the tests run against whatever Supabase project this
 * computer is set up for. Signed-in behaviour is covered by the database and unit tests, and was checked against a
 * local stand-in (docs/ADMIN_STAGE_01_REPORT.md).
 */
const PAGES = ["dashboard", "users", "rooms", "music", "playlists", "social", "moderation", "analytics", "integrations", "notifications", "system", "settings"];

test("every Control Room page sends a visitor to its own sign-in, with a real redirect", async ({ request }) => {
  for (const page of PAGES) {
    const response = await request.get(`/admin/${page}`, { maxRedirects: 0 });
    expect(response.status(), page).toBe(307);
    expect(response.headers()["location"], page).toContain("/admin/login");
  }
  const root = await request.get("/admin", { maxRedirects: 0 });
  expect(root.headers()["location"]).toContain("/admin/login");
});

test("the sign-in page is labelled, hidden from search engines and usable from the keyboard", async ({ page }) => {
  await page.goto("/admin/login");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to the SONORA Control Room" })).toBeAttached();
  await expect(page.getByText("CONTROL ROOM", { exact: true })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  // The form arrives a moment after the frame: a key pressed before it is in place would go nowhere.
  await expect(page.getByLabel("Email")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(page.getByLabel("Email")).toHaveAttribute("autocomplete", "username");
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("type", "password");
  await page.getByLabel("Email").focus();
  await expect(page.getByLabel("Email")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Password", { exact: true })).toBeFocused();
  await page.getByRole("link", { name: "Back to SONORA" }).click();
  await expect(page).toHaveURL(/\/$/);
  // Nothing on the public site points at the Control Room.
  await expect(page.locator('a[href^="/admin"]')).toHaveCount(0);
});

test("the sign-in page fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await page.goto("/admin/login");
  await expect(page.getByRole("button", { name: /Sign in to the Control Room/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test("no secret key is in anything the browser is given", async () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(js|css|html|json)$/.test(path)) files.push(path);
    }
  };
  walk(".next/static");
  expect(files.length).toBeGreaterThan(10);
  // A Supabase secret key, a service-role token (its payload says so), or a server-only setting's name.
  const secret = /sb_secret_[A-Za-z0-9_-]{8,}|InJvbGUiOiJzZXJ2aWNlX3JvbGUi|cm9sZSI6InNlcnZpY2Vfcm9sZ|SUPABASE_SERVICE_ROLE|YOUTUBE_API_KEY=|SONORA_COOKIE_SECRET=/;
  expect(files.filter((file) => secret.test(readFileSync(file, "utf8")))).toEqual([]);
});
