/**
 * The limit that is counted in the database (migration 19's api_take), called
 * as a real function with a stand-in for the database. Proves: the nearby
 * in-memory limiter still goes first, the database's "rate_limited" is a no,
 * and any other database trouble (including "the function is not there yet")
 * is NOT a reason to lock people out. A second test reads the SQL and checks
 * the numbers in the app match the numbers in the database.
 */
import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ rpc: async () => ({ error: null }) }) }));

import { createRateLimiter } from "@/lib/music/search/rate-limit";
import { API_BUCKETS, takeShared, type RpcClient } from "@/lib/rate-limit/shared";

const USER = "aaaaaaaa-0000-4000-8000-000000000001";

function client(answer: { error: { code?: string; message?: string } | null } | Error) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const rpc: RpcClient = {
    rpc: async (name, args) => {
      calls.push({ name, args });
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  return { rpc, calls };
}
const roomy = () => createRateLimiter({ windowMs: 60_000, max: 1000 });

describe("takeShared", () => {
  it("asks the database, by limit name, and lets a person through when the database says yes", async () => {
    const stub = client({ error: null });
    expect(await takeShared("music_search", USER, roomy(), stub.rpc)).toEqual({ allowed: true });
    expect(stub.calls).toEqual([{ name: "api_take", args: { p_bucket: "music_search" } }]);
  });

  it("says no, with the wait, when the database says rate_limited (54000)", async () => {
    const stub = client({ error: { code: "54000", message: "rate_limited" } });
    expect(await takeShared("friend_request", USER, roomy(), stub.rpc)).toEqual({ allowed: false, retryAfterSec: 60 });
  });

  it("turns a runaway page away from memory alone, without asking the database", async () => {
    const stub = client({ error: null });
    const tight = createRateLimiter({ windowMs: 60_000, max: 2 });
    await takeShared("gif_search", USER, tight, stub.rpc);
    await takeShared("gif_search", USER, tight, stub.rpc);
    const third = await takeShared("gif_search", USER, tight, stub.rpc);
    expect(third.allowed).toBe(false);
    expect(stub.calls).toHaveLength(2);
  });

  it("does not lock anyone out when the function is missing (migration not run) or the database hiccups", async () => {
    for (const answer of [
      { error: { code: "42883", message: "function public.api_take(text) does not exist" } },
      { error: { code: "PGRST202", message: "Could not find the function" } },
      { error: { code: "28000", message: "not_signed_in" } },
      { error: { message: "fetch failed" } },
      new Error("network down"),
    ]) {
      const stub = client(answer);
      expect(await takeShared("voice_ice", USER, roomy(), stub.rpc), JSON.stringify(answer)).toEqual({ allowed: true });
    }
  });
});

describe("the numbers", () => {
  it("are the same in the app and in migration 19", () => {
    const sql = readFileSync("supabase/migrations/20261214310000_security_hardening.sql", "utf8");
    const block = sql.slice(sql.indexOf("from (values"), sql.indexOf(") as b(name"));
    const fromSql = Object.fromEntries([...block.matchAll(/\('([a-z_]+)',\s*(\d+),\s*(\d+)\)/g)].map((m) => [m[1], { max: Number(m[2]), windowSeconds: Number(m[3]) }]));
    expect(fromSql).toEqual(API_BUCKETS);
  });
});
