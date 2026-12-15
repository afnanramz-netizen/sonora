import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

import { PASSWORD, deleteAccountThroughTheApp, readUsername, signIn, signUp, testEmail } from "./support/accounts";

/**
 * One person's whole life with SONORA on the TEST project: sign up, sign out and in, download their data, delete the
 * account, and find that the account is really gone. Runs in order and shares one account.
 */
test.describe.configure({ mode: "serial" });

const email = testEmail("solo");
let username = "";

test("signing up goes straight to the dashboard (the test project does not ask for an email confirmation)", async ({ page }) => {
  await signUp(page, { name: "E2E Solo", email });
  await expect(page).toHaveURL(/\/dashboard/);
  username = await readUsername(page);
  expect(username).toMatch(/^[a-z0-9_]{3,}$/);
});

test("the Settings page shows who you are", async ({ page }) => {
  await signIn(page, { email });
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto("/settings?tab=account");
  await expect(page.getByText(email)).toBeVisible();
  await expect(page.getByText(`@${username}`)).toBeVisible();
});

test("signing out closes the signed-in pages, and a wrong password is refused with a plain message", async ({ page }) => {
  await signIn(page, { email });
  await page.goto("/settings?tab=account");
  await page.getByRole("button", { name: /^Sign out$/ }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/login\?next=/);

  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("not-the-password-1");
  await page.getByRole("button", { name: /^Sign in$/ }).click();
  await expect(page.getByRole("alert").first()).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test("'Download my data' gives a file with this person's own data and nothing secret", async ({ page }) => {
  await signIn(page, { email });
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto("/settings?tab=account");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download my data" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^sonora-my-data-\d{4}-\d{2}-\d{2}\.json$/);
  const path = await download.path();
  const text = readFileSync(path!, "utf8");
  const data = JSON.parse(text) as { about: { service: string }; account: { email: string }; profile: { username: string; display_name: string } };
  expect(data.about.service).toBe("SONORA");
  expect(data.account.email).toBe(email);
  expect(data.profile.username).toBe(username);
  expect(data.profile.display_name).toBe("E2E Solo");
  expect(text).not.toContain(PASSWORD);
  expect(text).not.toMatch(/encrypted_password|access_token|refresh_token/);
});

test("deleting the account asks for the password and the username, then removes the account for good", async ({ page }) => {
  await signIn(page, { email });
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto("/settings?tab=account");
  await page.getByRole("button", { name: /Delete account/ }).click();
  const dialog = page.getByRole("dialog");

  // The wrong password: refused, nothing deleted.
  await dialog.getByLabel("Your password").fill("not-the-password-1");
  await dialog.getByLabel(/Type your username/).fill(username);
  await dialog.getByRole("checkbox", { name: /I understand/ }).check();
  await dialog.getByRole("button", { name: "Delete my account" }).click();
  await expect(dialog.getByText("That is not your password.")).toBeVisible();
  await expect(page).not.toHaveURL(/account-deleted/);

  // The wrong username: refused, nothing deleted.
  await dialog.getByLabel("Your password").fill(PASSWORD);
  await dialog.getByLabel(/Type your username/).fill("somebody-else");
  await dialog.getByRole("button", { name: "Delete my account" }).click();
  await expect(dialog.getByText("That is not your username.")).toBeVisible();
  await page.reload();
  await expect(page.getByText(`@${username}`)).toBeVisible();

  // The right ones.
  await deleteAccountThroughTheApp({ page, password: PASSWORD, username });
  await expect(page.getByRole("heading", { name: "Your account has been deleted" })).toBeVisible();
});

test("after deletion the account cannot sign in again, and the signed-in pages are closed", async ({ page }) => {
  await signIn(page, { email });
  await expect(page.getByRole("alert").first()).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?next=/);
});
