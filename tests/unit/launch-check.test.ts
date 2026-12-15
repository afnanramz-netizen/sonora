import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { launchFlags } from "@/config/launch";
import { legalFacts } from "@/config/legal";

import { blockersOf, formatReport, liveChecks, localChecks, parseChecklist, parseObjectLiteral, type CheckResult } from "../../scripts/launch-check.mjs";

const root = process.cwd();
const read = (file: string) => readFileSync(join(root, file), "utf8");
const ids = (results: CheckResult[], status: CheckResult["status"]) => results.filter((r) => r.status === status).map((r) => r.id);

describe("the readers of the two switch files cannot drift from the files", () => {
  it("read exactly what src/config/legal.ts and src/config/launch.ts export", () => {
    const legal = parseObjectLiteral(read("src/config/legal.ts"), "legalFacts")!;
    expect(legal.operatorName).toBe(legalFacts.operatorName);
    expect(legal.governingCountry).toBe(legalFacts.governingCountry);
    expect(legal.supportEmail).toBe(legalFacts.supportEmail);
    expect(legal.minimumAge).toBe(legalFacts.minimumAge);
    expect(legal.review).toBe(legalFacts.review);
    expect(legal.reportRetentionMonths).toBe(legalFacts.reportRetentionMonths);
    expect(parseObjectLiteral(read("src/config/launch.ts"), "launchFlags")!.accountTrustVerified).toBe(launchFlags.accountTrustVerified);
  });

  it("understand strings, numbers, true, false and null, ignore comments, and give null for a missing object", () => {
    const source = `export const thing: Thing = {\n  a: null,\n  b: "text",\n  c: 13, // note\n  d: true,\n  e: false,\n};`;
    expect(parseObjectLiteral(source, "thing")).toEqual({ a: null, b: "text", c: 13, d: true, e: false });
    expect(parseObjectLiteral("nothing here", "thing")).toBeNull();
  });
});

describe("the checklist file", () => {
  const items = parseChecklist(read("docs/LAUNCH_CHECKLIST.md"));

  it("has unique ids in the four sections, every box unticked today, and the blockers are the ones the approval package lists", () => {
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
    expect(items.filter((item) => item.id.startsWith("B")).length).toBeGreaterThanOrEqual(15);
    for (const prefix of ["B", "R", "D", "W"]) expect(items.some((item) => item.id.startsWith(prefix)), prefix).toBe(true);
    expect(items.filter((item) => item.ticked), "nothing is done and confirmed yet, so no box may be ticked").toEqual([]);
    for (const item of items) expect(item.text.length, item.id).toBeGreaterThan(20);
  });

  it("every automatic marker names a check the script really has", () => {
    const known = new Set(localChecks(base()).map((r) => r.id));
    for (const item of items.filter((i) => i.auto)) expect(known.has(item.auto!), `${item.id} auto:${item.auto}`).toBe(true);
  });

  it("is in the approval package: every blocker id appears in DEPLOYMENT_APPROVAL.md", () => {
    const approval = read("docs/DEPLOYMENT_APPROVAL.md");
    for (const item of items.filter((i) => i.id.startsWith("B"))) expect(approval, item.id).toContain(item.id);
  });
});

function base(overrides: Partial<Parameters<typeof localChecks>[0]> = {}): Parameters<typeof localChecks>[0] {
  return {
    legalSource: read("src/config/legal.ts"),
    launchSource: read("src/config/launch.ts"),
    environments: JSON.parse(read("config/environments.json")),
    pkg: { version: "0.12.0-rc.1" },
    changelog: read("CHANGELOG.md"),
    checklist: read("docs/LAUNCH_CHECKLIST.md"),
    git: { available: true, dirty: 3, branch: "main", tags: [] },
    ...overrides,
  };
}

const READY_LEGAL = `export const legalFacts: LegalFacts = {\n  operatorName: "Test Operator",\n  governingCountry: "Testland",\n  supportEmail: "help@example.test",\n  minimumAge: 13,\n  reportRetentionMonths: 12,\n  review: "reviewed",\n  lastChanged: "2026-12-16",\n};`;
const READY_LAUNCH = `export const launchFlags: LaunchFlags = {\n  accountTrustVerified: true,\n};`;
const READY_CHECKLIST = read("docs/LAUNCH_CHECKLIST.md").replace(/^- \[ \]/gm, "- [x]");

describe("the local checks", () => {
  it("fail today, and name why (nothing is filled in, reviewed, switched on, committed or tagged)", () => {
    const results = localChecks(base());
    expect(ids(results, "fail").sort()).toEqual(["changelog", "checklist", "flag", "git-clean", "git-tag", "legal", "legal-reviewed", "version"].sort());
    expect(blockersOf(results)).toBe(7); // the tag is a note-level failure
    expect(results.find((r) => r.id === "legal")!.detail).toContain("who operates SONORA");
    expect(results.find((r) => r.id === "domain")!.status).toBe("note");
  });

  it("pass when everything is true: facts, review, switch, final version, dated changelog, clean tagged main, every box ticked", () => {
    const results = localChecks(base({
      legalSource: READY_LEGAL,
      launchSource: READY_LAUNCH,
      pkg: { version: "0.12.0" },
      changelog: "# Changelog\n\n## [0.12.0] - 2026-12-20\n- things\n",
      checklist: READY_CHECKLIST,
      git: { available: true, dirty: 0, branch: "main", tags: ["v0.12.0"] },
    }));
    expect(ids(results, "fail")).toEqual([]);
    expect(blockersOf(results)).toBe(0);
  });

  it("each blocker fails alone when only it is wrong", () => {
    const good = {
      legalSource: READY_LEGAL,
      launchSource: READY_LAUNCH,
      pkg: { version: "0.12.0" },
      changelog: "## [0.12.0] - 2026-12-20\n",
      checklist: READY_CHECKLIST,
      git: { available: true, dirty: 0, branch: "main", tags: ["v0.12.0"] },
    };
    const cases: [string, Partial<Parameters<typeof localChecks>[0]>][] = [
      ["legal", { legalSource: READY_LEGAL.replace('supportEmail: "help@example.test"', "supportEmail: null") }],
      ["legal-reviewed", { legalSource: READY_LEGAL.replace('review: "reviewed"', 'review: "draft"') }],
      ["flag", { launchSource: READY_LAUNCH.replace("true", "false") }],
      ["version", { pkg: { version: "0.12.0-rc.1" } }],
      ["version", { pkg: { version: "0.1.0" }, changelog: "## [0.1.0] - 2026-12-12\n" }],
      ["changelog", { changelog: "## [Unreleased]\n" }],
      ["git-clean", { git: { available: true, dirty: 1, branch: "main", tags: ["v0.12.0"] } }],
      ["checklist", { checklist: READY_CHECKLIST.replace("- [x] **B01**", "- [ ] **B01**") }],
    ];
    for (const [id, change] of cases) {
      const results = localChecks(base({ ...good, ...change }));
      expect(ids(results, "fail"), id).toContain(id);
    }
  });

  it("catches a ticked box that the code contradicts", () => {
    const results = localChecks(base({ checklist: READY_CHECKLIST }));
    const mismatches = results.filter((r) => r.id.startsWith("mismatch-"));
    expect(mismatches.map((r) => r.id).sort()).toEqual(expect.arrayContaining(["mismatch-B03", "mismatch-B04", "mismatch-B06", "mismatch-B15", "mismatch-B16"]));
    expect(mismatches.every((r) => r.blocking && r.status === "fail")).toBe(true);
  });

  it("treats a missing git as a note, not a failure", () => {
    const results = localChecks(base({ git: { available: false } }));
    expect(results.find((r) => r.id === "git")!.status).toBe("note");
  });

  it("never prints a secret: the report holds only labels and plain details", () => {
    expect(formatReport(localChecks(base()), "x")).not.toMatch(/sb_secret|eyJ|password/i);
  });
});

/** A deployed site, pretended: each path answers with what the real site would send. */
function pretendSite(options: { indexing: boolean; draft?: boolean; ready?: boolean; healthStatus?: number; degradedButOk?: boolean; missing?: string[]; headers?: Record<string, string>; region?: string }) {
  const baseHeaders = { "strict-transport-security": "max-age=63072000", "x-frame-options": "DENY", "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin", "content-security-policy-report-only": "default-src 'self'", ...options.headers };
  return async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname;
    const respond = (status: number, body = "", headers: Record<string, string> = {}) => new Response(init?.method === "HEAD" ? null : body, { status, headers });
    if (url.protocol === "http:") return respond(308, "", { location: `https://${url.host}${path}` });
    if (options.missing?.includes(path)) return respond(404);
    if (path === "/api/health") return respond(options.healthStatus ?? 200, '{"status":"ok"}');
    if (path === "/api/health/ready" && options.degradedButOk) return respond(200, '{"status":"degraded"}');
    if (path === "/api/health/ready") return respond(options.ready === false ? 503 : 200, JSON.stringify({ status: options.ready === false ? "degraded" : "ready" }), { "x-vercel-id": `bom1::${options.region ?? "iad1"}::abc` });
    if (path === "/robots.txt") return respond(200, options.indexing ? "User-Agent: *\nAllow: /\nDisallow: /api/\nSitemap: https://example.test/sitemap.xml" : "User-Agent: *\nDisallow: /");
    if (path === "/dashboard") return respond(307, "", { location: "/login?next=/dashboard" });
    if (path === "/opengraph-image") return respond(200, "x", { "content-type": "image/png" });
    if (path === "/manifest.webmanifest") return respond(200, "{}");
    if (path === "/privacy") return respond(200, options.draft === false ? "<main>Privacy</main>" : '<p>This is a <strong class="x">draft</strong>.</p>');
    if (path === "/") return respond(200, `<html><head><meta name="robots" content="${options.indexing ? "index, follow" : "noindex, nofollow"}"/><link rel="canonical" href="https://example.test"/></head></html>`, baseHeaders);
    return respond(200, "ok", baseHeaders);
  };
}

describe("the live checks, against a pretend site", () => {
  const site = "https://example.test";

  it("pass for a hidden site that is set up as it should be before launch", async () => {
    const results = await liveChecks(site, pretendSite({ indexing: false }) as typeof fetch, { expect: "hidden" });
    expect(ids(results, "fail")).toEqual([]);
    expect(results.find((r) => r.id === "live-csp")!.status).toBe("note"); // report-only is noted, not failed
  });

  it("pass for a public site that is open to search engines and has final legal pages", async () => {
    const results = await liveChecks(site, pretendSite({ indexing: true, draft: false }) as typeof fetch, { expect: "public" });
    expect(ids(results, "fail")).toEqual([]);
  });

  it("fail for a site still hidden when public was expected, and still showing drafts", async () => {
    const results = await liveChecks(site, pretendSite({ indexing: false }) as typeof fetch, { expect: "public" });
    expect(ids(results, "fail")).toEqual(expect.arrayContaining(["live-robots", "live-noindex", "live-draft"]));
  });

  it("fail for a site that is open when it was expected to be hidden", async () => {
    const results = await liveChecks(site, pretendSite({ indexing: true }) as typeof fetch, { expect: "hidden" });
    expect(ids(results, "fail")).toEqual(expect.arrayContaining(["live-robots", "live-noindex"]));
  });

  it("fail when the database is not ready, a legal page is missing, or a security header is gone", async () => {
    const results = await liveChecks(site, pretendSite({ indexing: false, ready: false, missing: ["/terms"], headers: { "x-frame-options": "" } }) as typeof fetch, { expect: "hidden" });
    expect(ids(results, "fail")).toEqual(expect.arrayContaining(["live-ready", "live-page-/terms", "live-x-frame-options"]));
    expect(blockersOf(results)).toBeGreaterThanOrEqual(3);
  });

  it("does not call missing legal pages 'final': when the Privacy Policy does not open, the draft check says it could not be done", async () => {
    const hidden = await liveChecks(site, pretendSite({ indexing: false, missing: ["/privacy"] }) as typeof fetch, { expect: "hidden" });
    expect(hidden.find((r) => r.id === "live-draft")).toMatchObject({ status: "note" });
    expect(hidden.find((r) => r.id === "live-draft")!.detail).toContain("not checked");
    const open = await liveChecks(site, pretendSite({ indexing: true, missing: ["/privacy"], draft: false }) as typeof fetch, { expect: "public" });
    expect(open.find((r) => r.id === "live-draft")).toMatchObject({ status: "fail" });
  });

  it("checks the function region only when asked, and says which region it saw", async () => {
    const none = await liveChecks(site, pretendSite({ indexing: false }) as typeof fetch, {});
    expect(none.some((r) => r.id === "live-region")).toBe(false);
    const wrong = await liveChecks(site, pretendSite({ indexing: false, region: "iad1" }) as typeof fetch, { region: "icn1" });
    expect(wrong.find((r) => r.id === "live-region")).toMatchObject({ status: "fail", blocking: false });
    const right = await liveChecks(site, pretendSite({ indexing: false, region: "icn1" }) as typeof fetch, { region: "icn1" });
    expect(right.find((r) => r.id === "live-region")!.status).toBe("pass");
  });

  it("copes with a site that does not answer at all, without throwing, and fails the health check by name", async () => {
    const results = await liveChecks(site, (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch, {});
    expect(blockersOf(results)).toBeGreaterThan(5);
    expect(ids(results, "fail")).toEqual(expect.arrayContaining(["live-health", "live-ready", "live-robots"]));
  });

  it("fails the health check on an error answer, and fails 'ready' on a polite 200 that says degraded", async () => {
    const down = await liveChecks(site, pretendSite({ indexing: false, healthStatus: 500 }) as typeof fetch, {});
    expect(ids(down, "fail")).toContain("live-health");
    const degraded = await liveChecks(site, pretendSite({ indexing: false, degradedButOk: true }) as typeof fetch, {});
    expect(ids(degraded, "fail")).toContain("live-ready");
    expect(degraded.find((r) => r.id === "live-ready")!.detail).toContain("degraded");
  });

  it("only ever makes GET and HEAD requests (it cannot change anything)", async () => {
    const methods = new Set<string>();
    const spy = (async (input: string | URL | Request, init?: RequestInit) => {
      methods.add(init?.method ?? "GET");
      return pretendSite({ indexing: false })(input, init);
    }) as typeof fetch;
    await liveChecks(site, spy, {});
    expect([...methods].sort()).toEqual(["GET", "HEAD"]);
  });
});

describe("the script and its place in the project", () => {
  it("is wired to npm, reads and requests only, and writes no file", () => {
    expect((JSON.parse(read("package.json")) as { scripts: Record<string, string> }).scripts["launch:check"]).toBe("node scripts/launch-check.mjs");
    const source = read("scripts/launch-check.mjs");
    expect(source).not.toMatch(/writeFileSync|appendFileSync|unlinkSync|rmSync|mkdirSync/);
    expect(source).not.toMatch(/method:\s*"(POST|PUT|PATCH|DELETE)"/);
    expect(readdirSync(join(root, "scripts"))).toContain("launch-check.mjs");
  });
});
