/**
 * Runs the LIVE browser tests (Phase 12C): real sign-ups, two people at once, deleting an account, against
 * the separate TEST Supabase project.
 *
 *     npm run e2e:live                    everything in tests/live
 *     npm run e2e:live -- accounts        only files whose name contains "accounts"
 *
 * What it does, in this order, and stops at the first problem:
 *   1. reads .env.e2e.local (and the shell) and asks the guard (scripts/lib/live-target.mjs) whether the target is
 *      acceptable: it is NOT the production project, the key is not a secret key, you confirmed it is the test project;
 *   2. builds the app with the test project's address and every provider key (Spotify, YouTube, GIPHY, TURN) BLANKED,
 *      so a test can never use a real quota or a real key;
 *   3. searches the finished build for the production project's address and refuses to go on if it finds it;
 *   4. runs Playwright (playwright.live.config.ts), which checks the test project again before the first test;
 *   5. rebuilds the normal build with your normal settings, so `npm start` and `npm run e2e` are not left on a test build.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { liveEnvironment, parseEnvFile, projectRef, resolveLiveTarget, scanBuildForHost } from "./lib/live-target.mjs";

const PORT = 3403;
const root = process.cwd();
const production = JSON.parse(readFileSync(join(root, "config/environments.json"), "utf8")).production;

const fileEnv = existsSync(join(root, ".env.e2e.local")) ? parseEnvFile(readFileSync(join(root, ".env.e2e.local"), "utf8")) : {};
const merged = { ...fileEnv, ...process.env };
const resolved = resolveLiveTarget(merged, production);
if (!resolved.ok) {
  console.error("\nThe live tests will not run:\n");
  for (const problem of resolved.problems) console.error(`  - ${problem}`);
  console.error("\nSee docs/TEST_PROJECT.md. Nothing was built and nothing was changed.\n");
  process.exit(2);
}
const env = liveEnvironment(resolved.target, PORT, { ...process.env, ...fileEnv });
console.log(`[live tests] target: test project ${resolved.target.ref} (not production). Provider keys are blanked for this run.`);

function run(command, args, options = {}) {
  return spawnSync(command, args, { stdio: "inherit", cwd: root, ...options });
}

let exitCode = 1;
try {
  console.log("[live tests] building the app for the test project...");
  const build = run("npx", ["next", "build"], { env });
  if (build.status !== 0) {
    console.error("[live tests] the build failed; nothing was run.");
    exitCode = build.status ?? 1;
  } else {
    const leaks = scanBuildForHost(root, projectRef(production.supabaseUrl));
    if (leaks.length > 0) {
      console.error(`[live tests] REFUSING TO RUN: the test build contains the production project's address (${leaks.length}+ files, e.g. ${leaks[0]}).`);
      exitCode = 3;
    } else {
      console.log("[live tests] the build holds no trace of the production project. Running the tests.");
      const extra = process.argv.slice(2);
      const tests = run("npx", ["playwright", "test", "-c", "playwright.live.config.ts", ...extra], { env });
      exitCode = tests.status ?? 1;
    }
  }
} finally {
  console.log("[live tests] restoring the normal build...");
  const restore = run("npx", ["next", "build"], { env: { ...process.env } });
  if (restore.status !== 0) console.error("[live tests] the normal build could not be restored; run `npm run build`.");
}
process.exit(exitCode);
