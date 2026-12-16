import { expect, test } from "@playwright/test";

/** Signed out, as a visitor: closed doors stay closed, and the public routes say nothing they should not. */
const SIGNED_IN_PAGES = ["/dashboard", "/rooms", "/feed", "/friends", "/people", "/library", "/messages", "/settings", "/profile", "/discover"];

test.describe("signed out", () => {
  for (const path of SIGNED_IN_PAGES) {
    test(`${path} sends a visitor to sign in and brings them back afterwards`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(`/login\\?next=${encodeURIComponent(path).replace(/\./g, "\\.")}`));
      await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
    });
  }

  test("the health check says only that the app is running", async ({ request }) => {
    const response = await request.get("/api/health");
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ status: "ok", app: expect.any(String) });
  });

  test("the readiness check says 'ready' or 'degraded' and nothing else, and is never cached", async ({ request }) => {
    const response = await request.get("/api/health/ready");
    expect([200, 503]).toContain(response.status());
    const body = (await response.json()) as Record<string, unknown>;
    expect(Object.keys(body)).toEqual(["status"]);
    expect(["ready", "degraded"]).toContain(body.status);
    expect(response.headers()["cache-control"]).toContain("no-store");
  });

  test("a stranger cannot get a live-connection token", async ({ request }) => {
    const response = await request.get("/api/v1/realtime/token");
    expect([401, 403]).toContain(response.status());
    expect(JSON.stringify(await response.json())).not.toMatch(/eyJ|accessToken":"/);
  });

  test("'Download my data' gives a visitor nothing: refused from another site, refused when signed out, and a plain link cannot start it", async ({ request, baseURL }) => {
    const url = "/api/v1/account/export";
    const foreign = await request.post(url, { headers: { origin: "https://evil.example" } });
    expect(foreign.status()).toBe(403);
    const signedOut = await request.post(url, { headers: { origin: new URL(baseURL!).origin } });
    expect(signedOut.status()).toBe(401);
    expect(signedOut.headers()["cache-control"]).toContain("no-store");
    expect(signedOut.headers()["content-disposition"]).toBeUndefined();
    expect(JSON.stringify(await signedOut.json())).not.toMatch(/"account"|"profile"|email/);
    expect((await request.get(url)).status()).toBe(405);
  });

  test("an error report from outside a SONORA page is ignored: 204, empty", async ({ request }) => {
    const response = await request.post("/api/v1/client-error", { data: { where: "e2e.check", name: "Error", message: "from a test" } });
    expect(response.status()).toBe(204);
    expect(await response.text()).toBe("");
  });

  test("pages carry the security headers, and the site asks search engines to stay away", async ({ request }) => {
    const response = await request.get("/");
    const headers = response.headers();
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["permissions-policy"]).toContain("microphone=(self)");
    expect(headers["content-security-policy-report-only"]).toContain("default-src 'self'");
    expect(await response.text()).toContain('name="robots" content="noindex, nofollow"');
  });

  test("an address that does not exist gets a clear page, not a crash", async ({ page }) => {
    const response = await page.goto("/this-page-does-not-exist");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading").first()).toBeVisible();
  });
});
