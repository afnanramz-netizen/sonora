/**
 * The launch check (Phase 12F). It looks at things a script CAN check and tells you honestly about what it cannot.
 *
 *     npm run launch:check                              what the repository says about readiness
 *     npm run launch:check -- --live https://address    also asks a deployed site some public questions (read-only GET requests)
 *     npm run launch:check -- --live https://address --expect public --region icn1
 *
 * It reads files and makes plain GET requests. It changes nothing, signs nobody in, creates nothing and never prints a secret.
 * It cannot see your Vercel, Supabase, Spotify or GitHub dashboards: those items stay on docs/LAUNCH_CHECKLIST.md for a person.
 *
 * Exit code: 0 when nothing that blocks a launch failed, 1 when something did, 2 on a usage mistake. A blocker is anything marked
 * "blocker" below; the rest are notes.
 */
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

/** The values of a flat TypeScript object literal like `export const x = { a: null, b: "text", c: 13 }`. Nothing else. */
export function parseObjectLiteral(source, name) {
  const match = new RegExp(`export const ${name}[^=]*=\\s*\\{([\\s\\S]*?)\\n\\};`).exec(source);
  if (!match) return null;
  const out = {};
  for (const line of match[1].split("\n")) {
    const found = /^\s*([A-Za-z0-9_]+):\s*(.+?),?\s*(?:\/\/.*)?$/.exec(line);
    if (!found) continue;
    const raw = found[2].trim();
    out[found[1]] = raw === "null" ? null : raw === "true" ? true : raw === "false" ? false : /^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : /^"(.*)"$/.test(raw) ? raw.slice(1, -1) : raw;
  }
  return out;
}

/** `- [x] **B01** text <!-- auto:legal -->` lines of docs/LAUNCH_CHECKLIST.md. */
export function parseChecklist(markdown) {
  const items = [];
  let section = "";
  for (const line of markdown.split("\n")) {
    const heading = /^## (.+)$/.exec(line);
    if (heading) section = heading[1].trim();
    const item = /^- \[( |x|X)\] \*\*([A-Z]\d{2})\*\* (.*?)(?:\s*<!-- auto:([a-z-]+) -->)?\s*$/.exec(line);
    if (item) items.push({ section, id: item[2], ticked: item[1].toLowerCase() === "x", text: item[3].trim(), auto: item[4] ?? null });
  }
  return items;
}

const pass = (id, label, detail = "", blocking = true) => ({ id, label, status: "pass", detail, blocking });
const fail = (id, label, detail, blocking = true) => ({ id, label, status: "fail", detail, blocking });
const note = (id, label, detail) => ({ id, label, status: "note", detail, blocking: false });

/** What the repository itself says. `files` and `git` are injected so the checks can be tested without a real repository. */
export function localChecks({ legalSource, launchSource, environments, pkg, changelog, checklist, git }) {
  const results = [];
  const legal = parseObjectLiteral(legalSource, "legalFacts") ?? {};
  const missing = [
    ["operatorName", "who operates SONORA"],
    ["governingCountry", "the country whose law applies"],
    ["supportEmail", "a support email address"],
    ["minimumAge", "the minimum age"],
  ].filter(([key]) => !legal[key]).map(([, words]) => words);
  results.push(missing.length === 0 ? pass("legal", "The legal facts are filled in", "operator, country, support address, minimum age") : fail("legal", "The legal facts are filled in", `missing: ${missing.join(", ")}`));
  results.push(legal.review === "reviewed" ? pass("legal-reviewed", "The legal documents are marked reviewed") : fail("legal-reviewed", "The legal documents are marked reviewed", `review is "${legal.review ?? "unknown"}": a person qualified for your country has not signed off`));

  const flags = parseObjectLiteral(launchSource, "launchFlags") ?? {};
  results.push(flags.accountTrustVerified === true ? pass("flag", "Account deletion, data download and reporting were seen working on the live site (src/config/launch.ts)") : fail("flag", "Account deletion, data download and reporting were seen working on the live site (src/config/launch.ts)", "the owner's switch is off: migration 21 is not confirmed live"));

  const production = environments.production ?? {};
  results.push(typeof production.appUrl === "string" && production.appUrl.startsWith("https://") && typeof production.supabaseUrl === "string" ? pass("addresses", "config/environments.json names an https site address and the production database") : fail("addresses", "config/environments.json names an https site address and the production database", "the file is incomplete"));
  results.push(/\.vercel\.app$/.test(new URL(production.appUrl ?? "https://x.invalid").hostname) ? note("domain", "Own domain", `the site address is still ${production.appUrl}; a domain has not been chosen (not a blocker)`) : pass("domain", "Own domain", production.appUrl, false));

  const version = String(pkg.version ?? "");
  results.push(/^\d+\.\d+\.\d+$/.test(version) && version !== "0.1.0" ? pass("version", `package.json version ${version} is a final version`) : fail("version", `package.json version is ${version || "missing"}`, "a release candidate, the starter value 0.1.0, or unset; set the final version when the release is cut (docs/RELEASING.md)"));
  const dated = new RegExp(`^## \\[${version.replace(/\./g, "\\.")}\\] - \\d{4}-\\d{2}-\\d{2}`, "m").test(changelog);
  results.push(dated ? pass("changelog", `CHANGELOG.md has a dated section for ${version}`) : fail("changelog", "CHANGELOG.md has a dated section for the final version", 'the changes are still under "Unreleased"'));

  if (git.available) {
    results.push(git.dirty === 0 ? pass("git-clean", "Everything is committed") : fail("git-clean", "Everything is committed", `${git.dirty} changed or new files are not committed`));
    results.push(git.branch === "main" ? pass("git-branch", "On the main branch") : fail("git-branch", "On the main branch", `on "${git.branch}"`, false));
    results.push(git.tags.includes(`v${version}`) ? pass("git-tag", `This commit is tagged v${version}`) : fail("git-tag", `This commit is tagged v${version}`, "no release tag on this commit yet", false));
  } else {
    results.push(note("git", "Git state", "git is not available here, so the repository state was not checked"));
  }

  // The checklist: ticked boxes must agree with what the code says.
  const items = parseChecklist(checklist);
  const blockers = items.filter((item) => item.id.startsWith("B"));
  const ticked = blockers.filter((item) => item.ticked).length;
  results.push(ticked === blockers.length && blockers.length > 0 ? pass("checklist", `Every blocker on docs/LAUNCH_CHECKLIST.md is ticked (${ticked} of ${blockers.length})`) : fail("checklist", "Every blocker on docs/LAUNCH_CHECKLIST.md is ticked", `${ticked} of ${blockers.length} ticked: ${blockers.filter((item) => !item.ticked).map((item) => item.id).join(", ")} still open`));
  const byId = Object.fromEntries(results.map((result) => [result.id, result]));
  for (const item of items.filter((candidate) => candidate.auto && candidate.ticked)) {
    const result = byId[item.auto];
    if (result && result.status === "fail") results.push(fail(`mismatch-${item.id}`, `${item.id} is ticked on the checklist but the code says otherwise`, `${result.label}: ${result.detail}`));
  }
  return results;
}

/** Plain, read-only questions to a deployed site. `fetchFn` is injected for tests. */
export async function liveChecks(baseUrl, fetchFn, { expect = "hidden", region = null } = {}) {
  const base = baseUrl.replace(/\/+$/, "");
  const results = [];
  const get = async (path, init = {}) => {
    try {
      const response = await fetchFn(`${base}${path}`, { redirect: "manual", ...init });
      return { ok: true, response, text: init.method === "HEAD" ? "" : await response.text().catch(() => "") };
    } catch (error) {
      return { ok: false, error: String(error?.message ?? error), text: "" };
    }
  };
  const header = (r, name) => r.response.headers.get(name) ?? "";

  const health = await get("/api/health");
  results.push(health.ok && health.response.status === 200 ? pass("live-health", "/api/health answers") : fail("live-health", "/api/health answers", health.ok ? `status ${health.response.status}` : health.error));
  const ready = await get("/api/health/ready");
  let readyStatus = "";
  try { readyStatus = JSON.parse(ready.text).status; } catch { /* not JSON */ }
  results.push(ready.ok && ready.response.status === 200 && readyStatus === "ready" ? pass("live-ready", "/api/health/ready says ready (the database and sign-in answer)") : fail("live-ready", "/api/health/ready says ready", ready.ok ? `status ${ready.response.status}, "${readyStatus}"` : ready.error));
  if (region) {
    const id = ready.ok ? header(ready, "x-vercel-id") : "";
    results.push(id.includes(`::${region}::`) ? pass("live-region", `Functions run in ${region}`, id, false) : fail("live-region", `Functions run in ${region}`, id ? `x-vercel-id is ${id}` : "no x-vercel-id header (not on Vercel?)", false));
  }

  if (base.startsWith("https://")) {
    const http = await (async () => { try { const r = await fetchFn(base.replace("https://", "http://") + "/", { redirect: "manual" }); return r; } catch { return null; } })();
    results.push(http && [301, 302, 307, 308].includes(http.status) && (http.headers.get("location") ?? "").startsWith("https://") ? pass("live-https", "http:// goes to https://") : fail("live-https", "http:// goes to https://", http ? `status ${http.status}` : "no answer"));
  }

  const home = await get("/");
  const homeHeaders = home.ok ? home.response.headers : new Headers();
  for (const [name, wanted] of [["strict-transport-security", "max-age"], ["x-frame-options", "DENY"], ["x-content-type-options", "nosniff"], ["referrer-policy", "strict-origin"]]) {
    const value = homeHeaders.get(name) ?? "";
    results.push(value.includes(wanted) ? pass(`live-${name}`, `Header ${name}`, value) : fail(`live-${name}`, `Header ${name}`, value ? `got "${value}"` : "missing"));
  }
  const csp = homeHeaders.get("content-security-policy") ?? "";
  const cspReport = homeHeaders.get("content-security-policy-report-only") ?? "";
  results.push(csp ? pass("live-csp", "Content-Security-Policy is ENFORCED", "", false) : cspReport ? note("live-csp", "Content-Security-Policy", "still report-only: it reports but blocks nothing (decide when to enforce; docs/POST_LAUNCH_MONITORING.md)") : fail("live-csp", "Content-Security-Policy", "none at all", false));

  const robots = await get("/robots.txt");
  const hidden = robots.ok && /Disallow:\s*\/\s*$/m.test(robots.text) && !/Allow:\s*\//.test(robots.text);
  const open = robots.ok && /Allow:\s*\//.test(robots.text) && /Sitemap:/.test(robots.text);
  results.push(expect === "public" ? (open ? pass("live-robots", "robots.txt lets search engines in and names the sitemap") : fail("live-robots", "robots.txt lets search engines in and names the sitemap", hidden ? "it still hides the whole site (SONORA_ALLOW_INDEXING is off or the build is old)" : "unexpected content")) : (hidden ? pass("live-robots", "robots.txt hides the whole site (as it should before launch)") : fail("live-robots", "robots.txt hides the whole site (as it should before launch)", robots.ok ? `status ${robots.response.status}` : robots.error)));
  const meta = /<meta name="robots" content="([^"]*)"/.exec(home.text)?.[1] ?? "";
  results.push(expect === "public" ? (meta.includes("index") && !meta.includes("noindex") ? pass("live-noindex", "Pages no longer say noindex") : fail("live-noindex", "Pages no longer say noindex", `meta robots is "${meta || "absent"}"`)) : (meta.includes("noindex") ? pass("live-noindex", "Pages say noindex (as they should before launch)") : fail("live-noindex", "Pages say noindex (as they should before launch)", `meta robots is "${meta || "absent"}"`)));
  const canonical = /<link rel="canonical" href="([^"]*)"/.exec(home.text)?.[1] ?? "";
  results.push(canonical.replace(/\/$/, "") === base ? pass("live-canonical", "The canonical address is this site's address", canonical, false) : fail("live-canonical", "The canonical address is this site's address", `canonical is "${canonical || "absent"}", the site is ${base}`, false));

  for (const path of ["/privacy", "/terms", "/community-guidelines", "/cookies", "/copyright", "/contact", "/status", "/login", "/signup"]) {
    const page = await get(path);
    results.push(page.ok && page.response.status === 200 ? pass(`live-page-${path}`, `${path} opens`) : fail(`live-page-${path}`, `${path} opens`, page.ok ? `status ${page.response.status}` : page.error));
  }
  const draft = await get("/privacy");
  const privacyOpens = draft.ok && draft.response.status === 200;
  const showsDraft = /This is a <strong[^>]*>draft<\/strong>/.test(draft.text) || draft.text.includes("data-placeholder");
  results.push(!privacyOpens ? (expect === "public" ? fail("live-draft", "The legal pages no longer say 'draft' or show gaps", "the Privacy Policy does not open, so this could not be checked") : note("live-draft", "Legal pages", "not checked: the Privacy Policy does not open")) : expect === "public" ? (showsDraft ? fail("live-draft", "The legal pages no longer say 'draft' or show gaps", "the Privacy Policy still shows its draft banner or a marked gap") : pass("live-draft", "The legal pages no longer say 'draft' or show gaps")) : note("live-draft", "Legal pages", showsDraft ? "still drafts, as expected before launch" : "no longer drafts"));
  const dash = await get("/dashboard");
  results.push(dash.ok && [301, 302, 307, 308].includes(dash.response.status) && /\/login/.test(header(dash, "location")) ? pass("live-protected", "A signed-out visitor to /dashboard is sent to sign in") : fail("live-protected", "A signed-out visitor to /dashboard is sent to sign in", dash.ok ? `status ${dash.response.status}` : dash.error));
  const og = await get("/opengraph-image", { method: "HEAD" });
  results.push(og.ok && og.response.status === 200 && header(og, "content-type").startsWith("image/png") ? pass("live-og", "The sharing picture exists", "", false) : fail("live-og", "The sharing picture exists", og.ok ? `status ${og.response.status}` : og.error, false));
  const manifest = await get("/manifest.webmanifest", { method: "HEAD" });
  results.push(manifest.ok && manifest.response.status === 200 ? pass("live-manifest", "The web app manifest exists", "", false) : fail("live-manifest", "The web app manifest exists", manifest.ok ? `status ${manifest.response.status}` : manifest.error, false));
  return results;
}

export function formatReport(results, title) {
  const icon = { pass: "PASS", fail: "FAIL", note: "NOTE" };
  const lines = [`\n${title}`];
  for (const result of results) lines.push(`  ${icon[result.status]}  ${result.label}${result.detail ? `\n        ${result.detail}` : ""}${result.status === "fail" && !result.blocking ? "  (not a blocker)" : ""}`);
  const blockers = results.filter((result) => result.status === "fail" && result.blocking).length;
  lines.push(`  ${blockers === 0 ? "No blocker failed." : `${blockers} blocker${blockers === 1 ? "" : "s"} failed.`}`);
  return lines.join("\n");
}

export const blockersOf = (results) => results.filter((result) => result.status === "fail" && result.blocking).length;

function readGit(root) {
  const run = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try {
    return { available: true, dirty: run(["status", "--porcelain"]).split("\n").filter(Boolean).length, branch: run(["rev-parse", "--abbrev-ref", "HEAD"]), tags: run(["tag", "--points-at", "HEAD"]).split("\n").filter(Boolean) };
  } catch {
    return { available: false };
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const live = option("--live");
  const expect = option("--expect") ?? "hidden";
  if (!["hidden", "public"].includes(expect) || (live && !/^https?:\/\//.test(live))) {
    console.error("Usage: npm run launch:check -- [--live https://address] [--expect hidden|public] [--region icn1]");
    process.exit(2);
  }
  const root = process.cwd();
  const read = (file) => (existsSync(join(root, file)) ? readFileSync(join(root, file), "utf8") : "");
  const local = localChecks({
    legalSource: read("src/config/legal.ts"),
    launchSource: read("src/config/launch.ts"),
    environments: JSON.parse(read("config/environments.json") || "{}"),
    pkg: JSON.parse(read("package.json")),
    changelog: read("CHANGELOG.md"),
    checklist: read("docs/LAUNCH_CHECKLIST.md"),
    git: readGit(root),
  });
  console.log(formatReport(local, "What the repository says"));
  let blockers = blockersOf(local);
  if (live) {
    const results = await liveChecks(live, fetch, { expect, region: option("--region") ?? null });
    console.log(formatReport(results, `What ${live} says (expecting the site to be ${expect === "public" ? "OPEN to search engines" : "HIDDEN from search engines"})`));
    blockers += blockersOf(results);
  }
  console.log("\nNot checked by this script (see docs/LAUNCH_CHECKLIST.md): backups, the email sender, the Realtime setting, two-step sign-in, branch protection, the Spotify and YouTube dashboards, the relay for voice, monitoring, and every item that needs a person.\n");
  process.exit(blockers === 0 ? 0 : 1);
}
