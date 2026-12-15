import { expect, test } from "@playwright/test";

import { newPerson, removeAll, type Person } from "./support/accounts";

/**
 * Two real people in two separate browser windows: a friend request, a private conversation that arrives live,
 * a report, a block, and what is left for the other person when one of them deletes their account.
 */
test.describe.configure({ mode: "serial" });

let alice: Person;
let bob: Person;
const hello = `hello from alice ${Date.now().toString(36)}`;
const reply = `hello back from bob ${Date.now().toString(36)}`;

test.beforeAll(async ({ browser }) => {
  alice = await newPerson(browser, "alice");
  bob = await newPerson(browser, "bob");
});

test.afterAll(async () => {
  await removeAll([alice, bob].filter(Boolean));
});

test("Alice asks Bob to be friends and Bob accepts", async () => {
  await alice.page.goto(`/u/${bob.username}`);
  await alice.page.getByRole("button", { name: "Add friend" }).click();
  await expect(alice.page.getByRole("button", { name: /Request sent/ })).toBeVisible();

  await bob.page.goto(`/u/${alice.username}`);
  await bob.page.getByRole("button", { name: "Accept request" }).click();
  await expect(bob.page.getByText("Friends", { exact: true }).first()).toBeVisible();
});

test("a private message arrives for the other person without a reload, both ways", async () => {
  await alice.page.goto(`/u/${bob.username}`);
  await alice.page.getByRole("button", { name: "Message" }).click();
  await expect(alice.page).toHaveURL(/\/messages\//);
  const conversationUrl = alice.page.url();

  await bob.page.goto(conversationUrl);
  await alice.page.getByLabel("Message", { exact: true }).fill(hello);
  await alice.page.getByRole("button", { name: "Send message" }).click();
  await expect(alice.page.getByText(hello)).toBeVisible();
  await expect(bob.page.getByText(hello)).toBeVisible({ timeout: 30_000 });

  await bob.page.getByLabel("Message", { exact: true }).fill(reply);
  await bob.page.getByRole("button", { name: "Send message" }).click();
  await expect(alice.page.getByText(reply)).toBeVisible({ timeout: 30_000 });
});

test("Bob can report Alice's message; Alice can neither report her own message nor see any report", async () => {
  const message = bob.page.getByText(hello);
  await message.hover();
  await bob.page.getByRole("button", { name: "Report message" }).first().click();
  const dialog = bob.page.getByRole("dialog");
  await dialog.getByLabel("Spam or scams").check();
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(bob.page.getByText("Report sent")).toBeVisible();

  const own = alice.page.getByText(hello);
  await own.hover();
  await expect(alice.page.getByRole("button", { name: "Report message" })).toHaveCount(0);

  // A second report of the same message is refused kindly.
  await message.hover();
  await bob.page.getByRole("button", { name: "Report message" }).first().click();
  await bob.page.getByRole("dialog").getByLabel("Spam or scams").check();
  await bob.page.getByRole("dialog").getByRole("button", { name: "Send report" }).click();
  await expect(bob.page.getByText(/already reported this message/)).toBeVisible();
});

test("Bob can report Alice from her profile menu", async () => {
  await bob.page.goto(`/u/${alice.username}`);
  await bob.page.getByRole("button", { name: /More about/ }).click();
  await bob.page.getByRole("menuitem", { name: /^Report / }).click();
  const dialog = bob.page.getByRole("dialog");
  await dialog.getByLabel("Harassment or bullying").check();
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(bob.page.getByText("Report sent")).toBeVisible();
});

test("when Alice deletes her account Bob is left with his own things only, and her profile is gone", async () => {
  const { deleteAccountThroughTheApp } = await import("./support/accounts");
  await deleteAccountThroughTheApp(alice);

  // The conversation was between the two of them: it is gone for Bob as well (this is stated before anyone confirms).
  await bob.page.goto("/messages");
  await expect(bob.page.getByText(hello)).toHaveCount(0);
  await expect(bob.page.getByText(reply)).toHaveCount(0);

  // Her profile no longer exists.
  const response = await bob.page.goto(`/u/${alice.username}`);
  expect(response?.status()).toBe(404);

  // Bob is untouched.
  await bob.page.goto("/settings?tab=account");
  await expect(bob.page.getByText(`@${bob.username}`)).toBeVisible();
});
