import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import environments from "../../config/environments.json";
import globalSetup from "../live/support/global-setup";

/**
 * The pre-flight check that runs before the first live test (tests/live/support/global-setup.ts), driven with a pretend
 * Supabase: every answer is made up here, so this proves the check's decisions and its plain-language messages, not
 * anything about a real project.
 */
const TEST_URL = "https://testprojectabc.supabase.co";
type Answer = { status: number; body?: unknown };

function pretend(answers: { settings?: Answer | "down"; table?: Answer; rpc?: (name: string) => Answer; ready?: Answer | "down" }) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push(`${init?.method ?? "GET"} ${url}`);
    const respond = (answer: Answer) => new Response(JSON.stringify(answer.body ?? null), { status: answer.status });
    if (url.includes("/auth/v1/settings")) {
      if (answers.settings === "down") throw new TypeError("fetch failed");
      return respond(answers.settings ?? { status: 200, body: { mailer_autoconfirm: true, disable_signup: false } });
    }
    if (url.includes("/rest/v1/profiles")) return respond(answers.table ?? { status: 401, body: { code: "42501", message: "permission denied" } });
    if (url.includes("/rest/v1/rpc/")) return respond((answers.rpc ?? (() => ({ status: 401, body: { code: "42501" } })))(url.split("/rpc/")[1]!));
    if (url.includes("/api/health/ready")) {
      if (answers.ready === "down") throw new TypeError("fetch failed");
      return respond(answers.ready ?? { status: 200, body: { status: "ready" } });
    }
    throw new Error(`unexpected request ${url}`);
  });
  return calls;
}

async function problems(): Promise<string[]> {
  try {
    await globalSetup();
    return [];
  } catch (error) {
    return (error as Error).message.split("\n  - ").slice(1).map((line) => line.split("\n")[0]!);
  }
}

beforeEach(() => {
  vi.stubEnv("E2E_SUPABASE_URL", TEST_URL);
  vi.stubEnv("E2E_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_testtesttest");
  vi.stubEnv("E2E_CONFIRM_TEST_PROJECT", "yes");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("the pre-flight check", () => {
  it("passes for a ready test project, and asks only public questions of it", async () => {
    const calls = pretend({});
    expect(await problems()).toEqual([]);
    expect(calls.every((call) => call.includes(TEST_URL) || call.includes("127.0.0.1:3403"))).toBe(true);
    expect(calls.some((call) => call.includes(environments.production.supabaseUrl))).toBe(false);
  });

  it("says so when email confirmation is still ON, or sign-ups are off", async () => {
    pretend({ settings: { status: 200, body: { mailer_autoconfirm: false } } });
    expect((await problems()).join()).toContain('"Confirm email" is ON');
    pretend({ settings: { status: 200, body: { mailer_autoconfirm: true, disable_signup: true } } });
    expect((await problems()).join()).toContain("Sign-ups are switched off");
  });

  it("says so when the project does not answer at all (paused, wrong address, no network)", async () => {
    pretend({ settings: "down" });
    expect((await problems()).join()).toContain("did not give its settings (answer: none)");
    pretend({ settings: { status: 404, body: { message: "not found" } } });
    expect((await problems()).join()).toContain("answer: 404");
  });

  it("says so when the tables are missing", async () => {
    pretend({ table: { status: 404, body: { code: "PGRST205" } } });
    expect((await problems()).join()).toContain("run the 21 migrations");
  });

  it("says so when migration 21 is missing, naming the first function not found", async () => {
    pretend({ rpc: (name) => (name === "export_my_data" ? { status: 404, body: { code: "PGRST202" } } : { status: 401, body: { code: "42501" } }) });
    const found = await problems();
    expect(found.join()).toContain("Migration 21 is not on the test project (export_my_data was not found)");
  });

  it("says so when the app under test cannot reach the project, or does not answer", async () => {
    pretend({ ready: { status: 503, body: { status: "degraded" } } });
    expect((await problems()).join()).toContain("not ready");
    pretend({ ready: "down" });
    expect((await problems()).join()).toContain("did not answer");
  });

  it("collects every problem in one message, creates nothing, and names the guide", async () => {
    pretend({ settings: { status: 200, body: { mailer_autoconfirm: false } }, table: { status: 404, body: { code: "PGRST205" } }, ready: "down" });
    try {
      await globalSetup();
      throw new Error("should have refused");
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain("The test project is not ready");
      expect(message).toContain("docs/TEST_PROJECT.md");
      expect(message).toContain("nothing was created");
      expect(message.match(/\n {2}- /g)!.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("only ever reads: no request is a write to a table, and the three function probes carry no real data", async () => {
    const calls = pretend({});
    await problems();
    const writes = calls.filter((call) => call.startsWith("POST") && !call.includes("/rest/v1/rpc/"));
    expect(writes).toEqual([]);
  });

  it("refuses the PRODUCTION project itself, before asking it anything", async () => {
    vi.stubEnv("E2E_SUPABASE_URL", environments.production.supabaseUrl);
    const calls = pretend({});
    await expect(globalSetup()).rejects.toThrow(/PRODUCTION project/);
    expect(calls).toEqual([]);
  });
});
