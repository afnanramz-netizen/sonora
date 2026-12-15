import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Database speed measurements (Phase 11B). Not part of the normal test run: it builds a
 * database with a few million fake rows, which takes a while. Run with `npm run perf:db`.
 */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    include: ["tests/perf/**/*.perf.ts"],
    testTimeout: 1_800_000,
    hookTimeout: 1_800_000,
    fileParallelism: false,
  },
});
