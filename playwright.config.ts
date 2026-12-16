import { defineConfig } from "@playwright/test";

/**
 * Browser tests (Phase 11F). They open the BUILT app (run `npm run build` first) in a real Chromium, at a
 * desktop size and a phone size, and check the pages anyone can open without signing in: they load, are
 * usable by keyboard, fit the screen, respect "reduce motion", and meet the accessibility checks in
 * tests/e2e/support/audit-in-page.js. They never sign in, never write anything, and never talk to anything
 * but this local copy (plus whatever its own pages load).
 *
 *     npm run build
 *     npm run e2e
 *
 * Signed-in pages are not covered here: that needs a test account, which belongs on a separate test project
 * (Step 11E), never on the real one.
 */
const PORT = 3402;

/**
 * Other browsers (Phase 12D): `npm run e2e:cross` adds Firefox and WebKit (the engine of Safari; Playwright's own build, not Safari
 * itself) at desktop size, and WebKit at phone size. They are switched on by a setting so the ordinary run and GitHub's checks, which
 * install only Chromium, are unchanged.
 */
const CROSS = process.env.SONORA_CROSS_BROWSER === "1";

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "**/*.spec.ts",
  timeout: 30_000,
  expect: { timeout: 8_000 },
  fullyParallel: true,
  retries: 0,
  reporter: [["list"]],
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: "off", screenshot: "off", video: "off" },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
    { name: "phone", use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    ...(CROSS
      ? [
          { name: "firefox", use: { browserName: "firefox" as const, viewport: { width: 1280, height: 800 } } },
          { name: "webkit", use: { browserName: "webkit" as const, viewport: { width: 1280, height: 800 } } },
          { name: "webkit-phone", use: { browserName: "webkit" as const, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
        ]
      : []),
  ],
  webServer: {
    command: `npx next start -p ${PORT} -H 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
