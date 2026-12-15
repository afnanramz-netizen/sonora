import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";

/**
 * Making and removing test people (Phase 12C). Every account is made through the real sign-up page, the way a person
 * would, on the TEST project only (the guard has already refused anything else), and removed through the real
 * "Delete account" at the end of the file that made it. If deletion itself is broken the account stays behind on the
 * test project, which is harmless, and the test that cares about deletion fails loudly.
 */
export const PASSWORD = "Sonora-test-1234";
const RUN = Math.random().toString(36).slice(2, 8);

export interface Person {
  name: string;
  email: string;
  password: string;
  context: BrowserContext;
  page: Page;
  /** Filled in once the person has signed up and the Settings page was read. */
  username: string;
}

/** An address that can never be a real person's: the .test ending is reserved and is never delivered. */
export function testEmail(tag: string): string {
  return `e2e-${tag}-${RUN}-${Date.now().toString(36)}@sonora-e2e.test`;
}

export async function signUp(page: Page, details: { name: string; email: string; password?: string }) {
  const password = details.password ?? PASSWORD;
  await page.goto("/signup");
  await page.getByLabel("Full name").fill(details.name);
  await page.getByLabel("Email").fill(details.email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByRole("checkbox", { name: /I agree to the/ }).check();
  await page.getByRole("button", { name: "Create account" }).click();
  // With "Confirm email" off the sign-up returns a session and the app goes straight to the dashboard.
  await expect(page).toHaveURL(/\/dashboard/);
}

export async function signIn(page: Page, details: { email: string; password?: string }) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(details.email);
  await page.getByLabel("Password", { exact: true }).fill(details.password ?? PASSWORD);
  await page.getByRole("button", { name: /^Sign in$/ }).click();
}

/** Reads the username from Settings, Account. */
export async function readUsername(page: Page): Promise<string> {
  await page.goto("/settings?tab=account");
  const shown = await page.getByText(/^@[a-z0-9_]+$/).first().innerText();
  return shown.replace(/^@/, "");
}

/** A new browser window of their own with a new account in it. */
export async function newPerson(browser: Browser, tag: string): Promise<Person> {
  const context = await browser.newContext({ permissions: ["microphone"] });
  const page = await context.newPage();
  const name = `E2E ${tag}`;
  const email = testEmail(tag);
  await signUp(page, { name, email });
  const username = await readUsername(page);
  return { name, email, password: PASSWORD, context, page, username };
}

/** Deletes the account the way a person does: Settings, Account, Delete account. Returns when the "deleted" page shows. */
export async function deleteAccountThroughTheApp(person: Pick<Person, "page" | "password" | "username">) {
  await person.page.goto("/settings?tab=account");
  await person.page.getByRole("button", { name: /Delete account/ }).click();
  const dialog = person.page.getByRole("dialog");
  await dialog.getByLabel("Your password").fill(person.password);
  await dialog.getByLabel(/Type your username/).fill(person.username);
  await dialog.getByRole("checkbox", { name: /I understand/ }).check();
  await dialog.getByRole("button", { name: "Delete my account" }).click();
  await expect(person.page).toHaveURL(/\/account-deleted/, { timeout: 60_000 });
}

/** Removes people at the end of a file; never throws, so one failed clean-up does not hide the real result. */
export async function removeAll(people: Person[]) {
  for (const person of people) {
    try {
      await deleteAccountThroughTheApp(person);
    } catch {
      // Left behind on the test project. Harmless.
    }
    await person.context.close().catch(() => undefined);
  }
}
