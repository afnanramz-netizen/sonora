import { expect, test, type Page } from "@playwright/test";

/**
 * Real rooms in the universe (redesign Stage 4). Nobody can sign in here (there is no test account), so a
 * signed-in visitor is stood in for: the server's "guest" signal is changed to "member" on its way to the
 * browser, and the room list route is answered with a fixed list. Everything else is the real app: the loading
 * hook, the preview, and the join action, which really runs on the server and really refuses (no session).
 */
test.use({ reducedMotion: "reduce" });

const person = (id: string, name: string) => ({ id, username: name.toLowerCase().replace(/\W+/g, "_"), displayName: name, avatarUrl: null });
const room = (over: Record<string, unknown>) => ({
  id: "11111111-1111-4111-8111-111111111111",
  name: "Test room",
  description: null,
  category: "Music",
  source: "spotify",
  coverUrl: null,
  host: person("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "Test Host"),
  memberCount: 3,
  maxMembers: 20,
  hasSpace: true,
  isMember: false,
  createdAt: "2026-12-10T10:00:00Z",
  tags: [],
  moderators: [],
  listeningNow: 0,
  joinedToday: 0,
  friendsHere: { count: 0, people: [] },
  ...over,
});
const LIST = {
  rooms: [
    room({ name: "Late Shift", description: "Slow records after midnight.", listeningNow: 2, memberCount: 7, friendsHere: { count: 1, people: [person("cccccccc-cccc-4ccc-8ccc-cccccccccccc", "Friend One")] } }),
    room({ id: "22222222-2222-4222-8222-222222222222", name: "Focus Hall", category: "Focus", memberCount: 20, hasSpace: false }),
    room({ id: "33333333-3333-4333-8333-333333333333", name: "Friday Floor", category: "Party", isMember: true, listeningNow: 4 }),
  ],
  popularTags: [],
  total: 3,
  page: 1,
  pageSize: 12,
};

async function openAsMember(page: Page, answer: "list" | "failure" = "list") {
  const asked = { list: 0 };
  await page.route("**/api/v1/rooms/discover**", (route) => {
    asked.list += 1;
    return answer === "list"
      ? route.fulfill({ json: { ok: true, data: LIST } })
      : route.fulfill({ status: 500, json: { ok: false, error: { code: "internal", message: "Rooms could not be loaded. Try again in a moment." } } });
  });
  await page.route(
    (url) => url.pathname === "/",
    async (route) => {
      if (route.request().resourceType() !== "document") return route.continue();
      const response = await route.fetch();
      const body = await response.text();
      const marked = body.replace(/(universeViewer\\?":\\?")guest/g, "$1member");
      expect(marked, "the page must carry the viewer signal").not.toBe(body);
      await route.fulfill({ response, body: marked });
    },
  );
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  return asked;
}

const statuses = (page: Page) => page.locator("[data-room-status]").allInnerTexts();

test.describe("real rooms in the universe", () => {
  test("each environment says what the room list says, and figures are never invented", async ({ page }) => {
    const asked = await openAsMember(page);
    await expect.poll(() => statuses(page)).toEqual(["2 rooms · 2 listening now", "No open rooms yet", "1 room · 4 listening now"]);
    expect(asked.list).toBe(1);
    // Host and one friend in the first room; nobody in the empty one; the host of the third.
    await expect(page.locator("[data-universe-state]")).toHaveAttribute("data-figures", "2,0,1");
    await expect(page.getByText("figures and covers are placeholders")).toHaveCount(0);
  });

  test("the preview shows the room's own details, and Join runs the real action", async ({ page }) => {
    const asked = await openAsMember(page);
    const actions: string[] = [];
    page.on("request", (request) => void (request.method() === "POST" && request.headers()["next-action"] ? actions.push(request.url()) : undefined));
    await page.locator("#universe-room-midnight").click();
    const panel = page.getByRole("region", { name: "Late Shift" });
    await expect(panel).toContainText("Slow records after midnight.");
    await expect(panel).toContainText("Test Host");
    await expect(panel).toContainText("7 of 20");
    await expect(panel).toContainText("2 listening now");
    await expect(panel).toContainText("Friend One is here");
    await expect(panel).toContainText("Shown once you are inside");
    await expect(panel.getByRole("link", { name: /Test Host/ }).first()).toHaveAttribute("href", "/u/test_host");
    expect(actions, "opening a preview must not join").toEqual([]);

    const before = asked.list;
    await panel.getByRole("button", { name: "Join room" }).click();
    // The server really checks the login and refuses: nobody is signed in here.
    await expect(panel.getByRole("alert")).toContainText(/session has ended|not set up/i);
    expect(actions.length).toBe(1);
    await expect(page).toHaveURL(/\/$/);
    await expect.poll(() => asked.list).toBeGreaterThan(before);
  });

  test("a full room offers no Join, a room you are in opens directly, and an empty environment offers to create one", async ({ page }) => {
    await openAsMember(page);
    await page.locator("#universe-room-midnight").click();
    await page.getByRole("button", { name: /Focus Hall/ }).click();
    const full = page.getByRole("region", { name: "Focus Hall" });
    await expect(full).toContainText("This room is full (20 of 20)");
    await expect(full.getByRole("button", { name: "Join room" })).toHaveCount(0);
    await full.getByRole("button", { name: "Close preview" }).click();

    await page.locator("#universe-room-pulse").click();
    const mine = page.getByRole("region", { name: "Friday Floor" });
    await expect(mine.getByRole("link", { name: "Open room" })).toHaveAttribute("href", "/rooms/33333333-3333-4333-8333-333333333333");
    await expect(mine.getByRole("button", { name: "Join room" })).toHaveCount(0);
    await mine.getByRole("button", { name: "Close preview" }).click();

    await page.locator("#universe-room-lounge").click();
    const empty = page.getByRole("region", { name: "Acoustic Lounge" });
    await expect(empty).toContainText("No open rooms here yet.");
    await empty.getByRole("button", { name: "Create your own room" }).click();
    await expect(page.getByRole("dialog")).toContainText("Create a room");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(empty).toBeVisible();
  });

  test("when the list cannot be loaded it says so and can be asked again", async ({ page }) => {
    const asked = await openAsMember(page, "failure");
    await expect.poll(() => statuses(page)).toEqual(["Rooms could not be loaded", "Rooms could not be loaded", "Rooms could not be loaded"]);
    await page.locator("#universe-room-midnight").click();
    const panel = page.getByRole("region", { name: "Midnight Sessions" });
    await expect(panel.getByRole("alert")).toContainText("could not be loaded");
    const before = asked.list;
    await panel.getByRole("button", { name: "Try again" }).click();
    await expect.poll(() => asked.list).toBeGreaterThan(before);
  });
});
