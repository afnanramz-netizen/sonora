import { defineConfig } from "@playwright/test";

/**
 * Lab page-speed measurements (Phase 12D). Start with `npm run perf:lab` after `npm run build`. They open the BUILT app on this
 * computer in Chromium, signed out, and record what a page costs: when it first shows something (FCP), when its biggest part
 * appears (LCP), how much it shifts (CLS), how long the page is blocked (long tasks), how fast it answers a click, and how many
 * bytes of script, style, pictures and fonts it downloads.
 *
 * What this is and is not: a LAB measurement (one computer, a local server, no CDN, pretend slow phone). It finds heavy pages
 * and regressions; it does not say what real visitors on real phones will see. Run to run the times move by tens of percent, so
 * each page is measured five times and the median and the worst are reported. Nothing here signs in, writes or talks to
 * anything but this local copy.
 */
const PORT = 3404;

export default defineConfig({
  testDir: "tests/perf-lab",
  testMatch: "**/*.spec.ts",
  outputDir: "test-results/perf-lab",
  timeout: 600_000,
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [["list"]],
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: "off", screenshot: "off", video: "off" },
  projects: [{ name: "chromium" }],
  webServer: {
    command: `npx next start -p ${PORT} -H 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
