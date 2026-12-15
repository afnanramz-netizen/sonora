import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createReadinessCache, checkReadiness, type ReadinessDeps } from "@/lib/observability/readiness";

vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/server")>()), connection: async () => {} }));
const config = vi.hoisted(() => ({ configured: true }));
vi.mock("@/config/env.public", () => ({
  isSupabaseConfigured: () => config.configured,
  getSupabasePublicConfig: () => ({ url: "https://project.example.co", publishableKey: "sb_publishable_test" }),
}));

import { GET as ready } from "@/app/api/health/ready/route";
import { POST as clientError } from "@/app/api/v1/client-error/route";

const JWT = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk";

describe("POST /api/v1/client-error", () => {
  let error: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    error = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => error.mockRestore());

  const report = { where: "boundary.room.voice", name: "TypeError", code: "X1", message: "boom in room 72811d55-9721-42c6-94a8-1227ad552ab8 for sam@example.com", path: "/rooms/72811d55-9721-42c6-94a8-1227ad552ab8", context: { phase: "joining" }, diagnostics: { "live.connections": 1, "live.socket": "open" }, online: true };
  const send = (body: BodyInit, headers: Record<string, string> = {}) =>
    clientError(new NextRequest("http://localhost/api/v1/client-error", { method: "POST", body, headers: { origin: "http://localhost", "x-forwarded-for": "203.0.113.7", ...headers } }));

  it("writes one structured log line for a report from a SONORA page, and answers 204 with nothing in the body", async () => {
    const response = await send(JSON.stringify(report), { "x-forwarded-for": "198.51.100.1" });
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(error).toHaveBeenCalledTimes(1);
    expect(JSON.parse(error.mock.calls[0]![0] as string)).toMatchObject({
      level: "error",
      event: "client_error",
      where: "boundary.room.voice",
      error_name: "TypeError",
      error_code: "X1",
      error_message: "boom in room <id> for [email]",
      path: "/rooms/<id>",
      ctx_phase: "joining",
      "diag_live.connections": 1,
      "diag_live.socket": "open",
      online: true,
    });
  });

  it("keeps secrets, emails and typed text out of the line, whatever the browser sent", async () => {
    await send(JSON.stringify({ ...report, message: `leak ${JWT} sam@example.com`, context: { accessToken: JWT, said: "hello how are you doing today" } }), { "x-forwarded-for": "198.51.100.9" });
    const line = error.mock.calls[0]![0] as string;
    expect(line).not.toContain("eyJ");
    expect(line).not.toContain("sam@example.com");
    expect(line).not.toContain("hello how are you");
  });

  it("ignores requests that do not come from a SONORA page (another site, or no origin at all)", async () => {
    expect((await send(JSON.stringify(report), { origin: "https://evil.example", "x-forwarded-for": "198.51.100.2" })).status).toBe(204);
    const noOrigin = await clientError(new NextRequest("http://localhost/api/v1/client-error", { method: "POST", body: JSON.stringify(report), headers: { "x-forwarded-for": "198.51.100.2" } }));
    expect(noOrigin.status).toBe(204);
    expect(error).not.toHaveBeenCalled();
  });

  it("answers 204 and logs nothing for junk, empty, oversized or wrongly shaped bodies", async () => {
    const headers = { "x-forwarded-for": "198.51.100.3" };
    expect((await send("not json", headers)).status).toBe(204);
    expect((await send("", headers)).status).toBe(204);
    expect((await send("x".repeat(5000), headers)).status).toBe(204);
    expect((await send(JSON.stringify(report), { ...headers, "content-length": "99999" })).status).toBe(204);
    expect((await send(JSON.stringify({ ...report, padding: "x".repeat(5000) }), headers)).status).toBe(204);
    expect((await send(JSON.stringify({ hello: "world" }), headers)).status).toBe(204);
    expect((await send(JSON.stringify([report]), headers)).status).toBe(204);
    expect(error).not.toHaveBeenCalled();
  });

  it("stops logging from one address after 30 in a minute, but never says so", async () => {
    for (let index = 0; index < 50; index += 1) expect((await send(JSON.stringify(report), { "x-forwarded-for": "198.51.100.4" })).status).toBe(204);
    expect(error).toHaveBeenCalledTimes(30);
  });
});

describe("the readiness check", () => {
  const BASE = "https://project.example.co";
  type Answer = { status: number; body?: unknown } | "throw" | "hang";

  function setup(answers: { database?: Answer; auth?: Answer } = {}) {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const fetchMock = vi.fn(async (input: unknown, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => {
      const url = String(input);
      calls.push({ url, headers: init?.headers ?? {} });
      const answer = (url.includes("/rest/v1/") ? answers.database : answers.auth) ?? { status: 200, body: [] };
      if (answer === "throw") throw new Error("network down");
      if (answer === "hang") {
        return new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
      }
      return new Response(JSON.stringify(answer.body ?? {}), { status: answer.status, headers: { "content-type": "application/json" } });
    });
    let time = 1_000_000;
    const deps: ReadinessDeps = { supabaseUrl: BASE, publishableKey: "sb_publishable_test", fetch: fetchMock as unknown as typeof fetch, now: () => time };
    return { deps, calls, fetchMock, advance: (ms: number) => (time += ms) };
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it("is ready when the database answers 'not allowed' from itself (42501) and sign-in is healthy", async () => {
    const s = setup({ database: { status: 401, body: { code: "42501", message: "permission denied for table profiles" } }, auth: { status: 200 } });
    expect(await checkReadiness(s.deps)).toEqual({ ready: true, failed: [] });
  });

  it("is also ready if the database answers with rows", async () => {
    expect(await checkReadiness(setup({ database: { status: 200, body: [] } }).deps)).toEqual({ ready: true, failed: [] });
  });

  it("names the part that is not ready, and only that part", async () => {
    expect(await checkReadiness(setup({ database: { status: 503, body: { message: "could not connect" } } }).deps)).toEqual({ ready: false, failed: ["database"] });
    expect(await checkReadiness(setup({ auth: { status: 500 } }).deps)).toEqual({ ready: false, failed: ["auth"] });
    expect(await checkReadiness(setup({ database: "throw", auth: "throw" }).deps)).toEqual({ ready: false, failed: ["database", "auth"] });
  });

  it("does not count a missing table, a wrong key or a different refusal as ready", async () => {
    for (const database of [{ status: 404, body: { code: "PGRST205" } }, { status: 401, body: { message: "Invalid API key" } }, { status: 403, body: {} }, { status: 401, body: "not json" }] as Answer[]) {
      expect((await checkReadiness(setup({ database }).deps)).failed).toEqual(["database"]);
    }
  });

  it("gives up on a hanging service after 5 seconds instead of hanging itself", async () => {
    const s = setup({ database: "hang", auth: "hang" });
    const pending = checkReadiness(s.deps);
    await vi.advanceTimersByTimeAsync(5_100);
    expect(await pending).toEqual({ ready: false, failed: ["database", "auth"] });
  });

  it("asks only two small questions, only of the project, with only the public key", async () => {
    const s = setup();
    await checkReadiness(s.deps);
    expect(s.calls.map((call) => call.url).sort()).toEqual([`${BASE}/auth/v1/health`, `${BASE}/rest/v1/profiles?select=id&limit=1`]);
    for (const call of s.calls) {
      expect(call.headers).toEqual({ apikey: "sb_publishable_test", Accept: "application/json" });
    }
  });

  it("makes ONE real check per 10 seconds however often it is asked, and callers arriving together share it", async () => {
    const s = setup();
    const ready = createReadinessCache(s.deps);
    await Promise.all([ready(), ready(), ready(), ready()]);
    expect(s.fetchMock).toHaveBeenCalledTimes(2);
    s.advance(9_000);
    await ready();
    expect(s.fetchMock).toHaveBeenCalledTimes(2);
    s.advance(1_500);
    await ready();
    expect(s.fetchMock).toHaveBeenCalledTimes(4);
  });
});

describe("GET /api/health/ready", () => {
  let error: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    error = vi.spyOn(console, "error").mockImplementation(() => {});
    config.configured = true;
  });
  afterEach(() => {
    error.mockRestore();
    vi.unstubAllGlobals();
  });

  it("answers 'degraded' (503) when accounts are not set up, and nothing more", async () => {
    config.configured = false;
    const response = await ready();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "degraded" });
  });

  async function freshRoute(answers: { database: { status: number; body: unknown }; auth: { status: number } }) {
    vi.resetModules();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown) => {
        const answer = String(input).includes("/rest/v1/") ? answers.database : answers.auth;
        return new Response(JSON.stringify((answer as { body?: unknown }).body ?? {}), { status: answer.status });
      }),
    );
    return (await import("@/app/api/health/ready/route")).GET;
  }

  it("answers 200 {status: ready} and nothing else when the database and sign-in answer", async () => {
    const get = await freshRoute({ database: { status: 401, body: { code: "42501" } }, auth: { status: 200 } });
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "ready" });
    expect(error).not.toHaveBeenCalled();
  });

  it("answers 503 {status: degraded} and nothing else when something is down, and writes which part to the log (not to the answer)", async () => {
    const get = await freshRoute({ database: { status: 503, body: { message: "could not connect" } }, auth: { status: 200 } });
    const response = await get();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "degraded" });
    expect(error).toHaveBeenCalledTimes(1);
    expect(JSON.parse(error.mock.calls[0]![0] as string)).toMatchObject({ level: "error", event: "readiness_failed", database_down: true, auth_down: false });
  });
});
