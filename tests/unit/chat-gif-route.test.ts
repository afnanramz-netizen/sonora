/**
 * The GIF search route, called as a real route handler with the session and GIPHY replaced by
 * fakes. Proves: the order of checks, that the GIPHY key is used only on the server and never
 * sent back, that only a GIF id, a size and a short title come out, that answers are kept for
 * ten minutes so one popular search costs one GIPHY call, and that every failure is plain words.
 */
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  configured: true,
  user: { id: "aaaaaaaa-0000-4000-8000-000000000001" } as { id: string } | null,
  key: "TEST-KEY-should-never-leave-the-server" as string | null,
}));

vi.mock("@/config/env.public", () => ({ isSupabaseConfigured: () => state.configured, getSupabasePublicConfig: () => ({ url: "https://p.supabase.co", publishableKey: "pk" }) }));
vi.mock("@/config/env.server", () => ({ getGiphyConfig: () => (state.key ? { apiKey: state.key } : null) }));
vi.mock("@/lib/auth/session", () => ({ getAuthUser: async () => state.user }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({}) }));

import { GET } from "@/app/api/v1/chat/gifs/route";

const HOST = "sonora.test";
const get = (query: string, headers: Record<string, string> = {}) => GET(new NextRequest(`http://${HOST}/api/v1/chat/gifs${query}`, { headers: { origin: `http://${HOST}`, ...headers } }));
const json = async (response: Response) => (await response.json()) as { ok: boolean; data?: { items: { id: string; width: number; height: number; title: string | null }[]; next: number | null }; error?: { code: string; message: string } };
const entry = (id: string) => ({ id, title: `Title ${id}`, images: { fixed_width: { width: "200", height: "120", url: "https://media1.giphy.com/media/v1.SECRET/xyz/200w.gif?cid=secret" } }, user: { username: "x" }, url: "https://giphy.com/x" });
const giphy = (ids: string[], total = 100) => new Response(JSON.stringify({ data: ids.map(entry), pagination: { total_count: total, count: ids.length, offset: 0 } }), { status: 200 });

let calls: string[] = [];
let userSerial = 0;
beforeEach(() => {
  state.configured = true;
  userSerial += 1;
  state.user = { id: `aaaaaaaa-0000-4000-8000-${String(userSerial).padStart(12, "0")}` }; // a new person each test: their own search allowance
  state.key = "TEST-KEY-should-never-leave-the-server";
  calls = [];
});
afterEach(() => vi.unstubAllGlobals());

function upstream(handler: (url: URL) => Response | Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(async (input: URL | string) => {
    const url = new URL(String(input));
    calls.push(url.toString());
    return handler(url);
  }));
}

describe("the order of checks", () => {
  it("answers 'not set up' without touching GIPHY when accounts are not configured", async () => {
    state.configured = false;
    upstream(() => giphy(["aaaaa11111"]));
    expect((await get("?q=cats")).status).toBe(503);
    expect(calls).toEqual([]);
  });
  it("refuses a request from another site, and a signed-out visitor, before GIPHY is asked", async () => {
    upstream(() => giphy(["aaaaa11111"]));
    expect((await get("?q=cats", { origin: "https://evil.example" })).status).toBe(403);
    state.user = null;
    expect((await get("?q=cats")).status).toBe(401);
    expect(calls).toEqual([]);
  });
  it("says GIFs are not set up when there is no key, in plain words", async () => {
    state.key = null;
    upstream(() => giphy(["aaaaa11111"]));
    const response = await get("?q=cats");
    expect(response.status).toBe(503);
    expect((await json(response)).error?.message).toBe("GIFs are not set up on this server yet.");
    expect(calls).toEqual([]);
  });
  it("limits each person to 30 searches a minute", async () => {
    upstream(() => giphy(["aaaaa11111"]));
    for (let i = 0; i < 30; i += 1) expect((await get(`?q=word${i}`)).status).toBe(200);
    const blocked = await get("?q=one-too-many");
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
    expect(calls).toHaveLength(30);
  });
});

describe("asking GIPHY", () => {
  it("searches with the key, a family-friendly rating, a page size and the person's words", async () => {
    upstream(() => giphy(["aaaaa11111"]));
    await get("?q=funny%20cat&offset=24");
    const url = new URL(calls[0]!);
    expect(url.origin + url.pathname).toBe("https://api.giphy.com/v1/gifs/search");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ q: "funny cat", limit: "24", offset: "24", rating: "pg", api_key: state.key });
  });
  it("shows what is popular when nothing is typed", async () => {
    upstream(() => giphy(["aaaaa11111"]));
    await get("");
    expect(new URL(calls[0]!).pathname).toBe("/v1/gifs/trending");
    expect(new URL(calls[0]!).searchParams.has("q")).toBe(false);
  });
  it("tidies the words and the page start before asking", async () => {
    upstream(() => giphy(["aaaaa11111"]));
    await get(`?q=${encodeURIComponent("  a\u0001b\n\n" + "x".repeat(80))}&offset=-5`);
    const url = new URL(calls[0]!);
    expect(url.searchParams.get("q")!.length).toBeLessThanOrEqual(50);
    expect(url.searchParams.get("q")).not.toMatch(/[\u0000-\u001f]/);
    expect(url.searchParams.get("offset")).toBe("0");
    await get("?q=other&offset=99999");
    expect(new URL(calls[1]!).searchParams.get("offset")).toBe("0");
    await get("?q=third&offset=abc");
    expect(new URL(calls[2]!).searchParams.get("offset")).toBe("0");
  });
});

describe("the answer", () => {
  it("is cut down to a GIF id, a size and a title, and never carries the key or an address", async () => {
    upstream(() => giphy(["aaaaa11111", "bbbbb22222"], 60));
    const response = await get("?q=cats");
    const text = await response.clone().text();
    const body = await json(response);
    expect(body.data).toEqual({
      items: [
        { id: "aaaaa11111", width: 200, height: 120, title: "Title aaaaa11111" },
        { id: "bbbbb22222", width: 200, height: 120, title: "Title bbbbb22222" },
      ],
      next: 2,
    });
    expect(text).not.toContain(state.key!);
    expect(text).not.toMatch(/https?:|giphy\.com|secret|cid=/i);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
  it("drops entries that are not a plain id with a sane size", async () => {
    upstream(() => new Response(JSON.stringify({ data: [entry("../../evil"), entry("aaaaa11111"), { id: "ccccc33333" }, null, "x"], pagination: { total_count: 1, count: 5 } })));
    expect((await json(await get("?q=mixed"))).data!.items.map((item) => item.id)).toEqual(["aaaaa11111"]);
  });
  it("keeps each page of a search apart", async () => {
    upstream((url) => giphy([url.searchParams.get("offset") === "0" ? "firstpage01" : "nextpage002"], 100));
    const first = await json(await get("?q=pages&offset=0"));
    const second = await json(await get("?q=pages&offset=24"));
    const firstAgain = await json(await get("?q=pages&offset=0"));
    expect(first.data!.items[0]!.id).toBe("firstpage01");
    expect(second.data!.items[0]!.id).toBe("nextpage002");
    expect(firstAgain.data!.items[0]!.id).toBe("firstpage01");
    expect(calls).toHaveLength(2);
  });

  it("is kept for ten minutes: the same search twice asks GIPHY once", async () => {
    upstream(() => giphy(["aaaaa11111"]));
    await get("?q=Dancing");
    await get("?q=dancing"); // same words, any capitals
    await get("?q=dancing&offset=24"); // another page is another question
    expect(calls).toHaveLength(2);
  });
});

describe("when GIPHY has a problem", () => {
  it("passes on a busy signal in plain words", async () => {
    upstream(() => new Response("{}", { status: 429 }));
    const response = await get("?q=busy");
    expect(response.status).toBe(429);
    expect((await json(response)).error?.message).toMatch(/busy right now/);
  });
  it("says the GIFs could not be loaded for any other failure, without passing on GIPHY's words", async () => {
    for (const make of [() => new Response("secret upstream message", { status: 500 }), () => new Response("not json at all", { status: 200 }), () => { throw new Error("network down with api_key=" + state.key); }]) {
      upstream(make as () => Response);
      const response = await get(`?q=broken${Math.random()}`);
      expect(response.status).toBe(503);
      const text = await response.text();
      expect(text).toMatch(/could not be loaded/);
      expect(text).not.toMatch(/secret upstream|api_key|network down/);
    }
  });
  it("does not remember a failed search", async () => {
    upstream(() => new Response("{}", { status: 500 }));
    await get("?q=retryme");
    upstream(() => giphy(["aaaaa11111"]));
    expect((await get("?q=retryme")).status).toBe(200);
  });
});
