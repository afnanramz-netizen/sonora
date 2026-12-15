import { defineConfig } from "@playwright/test";

import production from "./config/environments.json";
import { liveEnvironment, resolveLiveTarget } from "./scripts/lib/live-target.mjs";

/**
 * The LIVE browser tests (Phase 12C). Start them with `npm run e2e:live` (scripts/e2e-live.mjs), which builds the
 * app for the TEST project first. This file refuses to load unless the guard accepts the target, so running
 * `npx playwright test -c playwright.live.config.ts` by hand cannot reach production either.
 *
 * They use a real Chromium with a FAKE microphone and a FAKE screen (no real device is touched), sign up their own
 * accounts on the test project, and delete them again through "Delete account" at the end.
 */
const PORT = 3403;
const resolved = resolveLiveTarget(process.env, production.production);
if (!resolved.ok) {
  throw new Error(`The live tests will not run:\n  - ${resolved.problems.join("\n  - ")}\nSee docs/TEST_PROJECT.md.`);
}

export default defineConfig({
  testDir: "tests/live",
  testMatch: "**/*.spec.ts",
  outputDir: "test-results/live",
  globalSetup: "./tests/live/support/global-setup.ts",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  // One at a time: Supabase limits sign-ups per address, and the accounts are the shared, scarce thing.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    permissions: ["microphone"],
    launchOptions: {
      args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--auto-select-desktop-capture-source=Entire screen"],
    },
  },
  projects: [{ name: "desktop", use: { viewport: { width: 1280, height: 800 } } }],
  webServer: {
    command: `npx next start -p ${PORT} -H 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}/api/health`,
    env: liveEnvironment(resolved.target, PORT, process.env) as Record<string, string>,
    reuseExistingServer: false,
    timeout: 60_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
