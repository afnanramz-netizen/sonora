/**
 * The Content-Security-Policy and the violation reports (Phase 11A). Proves: the
 * policy keeps its hard limits (no plug-ins, no framing, no base-tag or form
 * tricks, scripts only from SONORA and the listed players), names the exact
 * Supabase project when known, and the report route keeps only four harmless
 * fields, caps what it reads, limits floods and always answers 204.
 */
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/v1/csp-report/route";
import { buildContentSecurityPolicy, summarizeCspReports } from "@/lib/security/csp";

const directive = (policy: string, name: string) => policy.split("; ").find((part) => part.startsWith(`${name} `))?.slice(name.length + 1).split(" ") ?? [];

describe("buildContentSecurityPolicy", () => {
  const policy = buildContentSecurityPolicy({ supabaseUrl: "https://abcd1234.supabase.co" });

  it("keeps the hard limits", () => {
    expect(directive(policy, "default-src")).toEqual(["'self'"]);
    expect(directive(policy, "object-src")).toEqual(["'none'"]);
    expect(directive(policy, "base-uri")).toEqual(["'self'"]);
    expect(directive(policy, "form-action")).toEqual(["'self'"]);
    expect(directive(policy, "frame-ancestors")).toEqual(["'none'"]);
    expect(directive(policy, "report-uri")).toEqual(["/api/v1/csp-report"]);
  });

  it("allows scripts only from SONORA and the players it embeds, never everything and never eval", () => {
    const scripts = directive(policy, "script-src");
    expect(scripts).not.toContain("*");
    expect(scripts).not.toContain("'unsafe-eval'");
    expect(scripts.filter((v) => v.startsWith("https://"))).toEqual(["https://sdk.scdn.co", "https://www.youtube.com", "https://s.ytimg.com"]);
    expect(policy).not.toMatch(/(^|[ ;])\*([ ;]|$)/);
    expect(policy).not.toContain("http:");
  });

  it("names the exact Supabase project (web and live connection) when it is known, and a wildcard only when it is not", () => {
    expect(directive(policy, "connect-src")).toEqual(expect.arrayContaining(["https://abcd1234.supabase.co", "wss://abcd1234.supabase.co"]));
    expect(policy).not.toContain("*.supabase.co");
    const unknown = buildContentSecurityPolicy();
    expect(unknown).toContain("https://*.supabase.co");
    expect(unknown).toContain("wss://*.supabase.co");
    expect(buildContentSecurityPolicy({ supabaseUrl: "not a url" })).toContain("*.supabase.co");
  });

  it("is a single line a header can carry", () => {
    expect(policy).not.toMatch(/[\r\n]/);
    expect(policy.length).toBeLessThan(2000);
  });
});

describe("summarizeCspReports", () => {
  it("reads the older report format and keeps only four fields, with the origin and the path", () => {
    const out = summarizeCspReports({
      "csp-report": {
        "document-uri": "https://sonora.example/rooms/abc?token=SECRET#frag",
        "blocked-uri": "https://evil.example/steal.js?cookie=SECRET",
        "effective-directive": "script-src-elem",
        "violated-directive": "script-src-elem",
        "original-policy": "default-src 'self'",
        "script-sample": "alert(document.cookie)",
        disposition: "report",
      },
    });
    expect(out).toEqual([{ directive: "script-src-elem", blocked: "https://evil.example", page: "/rooms/abc", disposition: "report" }]);
    expect(JSON.stringify(out)).not.toMatch(/SECRET|alert|original/);
  });

  it("reads the newer format, and names inline, eval and data blocks plainly", () => {
    const out = summarizeCspReports([
      { type: "csp-violation", body: { documentURL: "https://sonora.example/dashboard", blockedURL: "inline", effectiveDirective: "script-src-elem", disposition: "enforce" } },
      { type: "csp-violation", body: { documentURL: "https://sonora.example/", blockedURL: "data:image/png;base64,AAAA", effectiveDirective: "img-src" } },
      { type: "deprecation", body: { id: "x" } },
    ]);
    expect(out).toEqual([
      { directive: "script-src-elem", blocked: "inline", page: "/dashboard", disposition: "enforce" },
      { directive: "img-src", blocked: "data", page: "/", disposition: "report" },
    ]);
  });

  it("ignores anything malformed, and caps a flood inside one report", () => {
    for (const junk of [null, 5, "x", {}, [], [1, 2], { "csp-report": 7 }, { "csp-report": { "effective-directive": "<script>" } }, [{ type: "csp-violation" }]]) {
      expect(summarizeCspReports(junk)).toEqual([]);
    }
    const many = Array.from({ length: 50 }, () => ({ type: "csp-violation", body: { effectiveDirective: "img-src", blockedURL: "https://a.example/x", documentURL: "https://s.example/" } }));
    expect(summarizeCspReports(many)).toHaveLength(10);
    const long = summarizeCspReports({ "csp-report": { "effective-directive": "img-src", "blocked-uri": `https://${"a".repeat(500)}.example/x`, "document-uri": `https://s.example/${"b".repeat(500)}` } });
    expect(long[0]!.page.length).toBeLessThanOrEqual(120);
    expect(long[0]!.blocked.length).toBeLessThanOrEqual(130);
  });
});

describe("POST /api/v1/csp-report", () => {
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  const send = (body: BodyInit, headers: Record<string, string> = {}) =>
    POST(new NextRequest("http://localhost/api/v1/csp-report", { method: "POST", body, headers: { "x-forwarded-for": "203.0.113.7", ...headers } }));
  const report = JSON.stringify({ "csp-report": { "effective-directive": "img-src", "blocked-uri": "https://x.example/p.png", "document-uri": "https://s.example/feed?a=1" } });

  it("logs one plain line per violation and answers 204 with nothing in the body", async () => {
    const response = await send(report, { "x-forwarded-for": "198.51.100.1" });
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.parse(warn.mock.calls[0]![0] as string)).toEqual({ event: "csp_violation", directive: "img-src", blocked: "https://x.example", page: "/feed", disposition: "report" });
  });

  it("answers 204 and logs nothing for junk, empty, oversized or wrongly typed bodies", async () => {
    expect((await send("not json", { "x-forwarded-for": "198.51.100.2" })).status).toBe(204);
    expect((await send("", { "x-forwarded-for": "198.51.100.2" })).status).toBe(204);
    expect((await send("x".repeat(9000), { "x-forwarded-for": "198.51.100.2" })).status).toBe(204);
    expect((await send(report, { "x-forwarded-for": "198.51.100.2", "content-length": "99999" })).status).toBe(204);
    // A valid report padded past 8 KB, with no length header to go by: still read as too big.
    const padded = JSON.stringify({ "csp-report": { "effective-directive": "img-src", "blocked-uri": "https://x.example/p.png", "document-uri": "https://s.example/", padding: "x".repeat(9000) } });
    expect((await send(padded, { "x-forwarded-for": "198.51.100.2" })).status).toBe(204);
    expect((await send(JSON.stringify({ hello: "world" }), { "x-forwarded-for": "198.51.100.2" })).status).toBe(204);
    expect(warn).not.toHaveBeenCalled();
  });

  it("stops logging from one address after a minute's worth, but never says so", async () => {
    let logged = 0;
    for (let i = 0; i < 80; i += 1) {
      const response = await send(report, { "x-forwarded-for": "198.51.100.3" });
      expect(response.status).toBe(204);
    }
    logged = warn.mock.calls.length;
    expect(logged).toBe(60);
  });
});
