#!/usr/bin/env node
/**
 * Control Room access check for a RUNNING site, as a visitor who is not signed in.
 *
 *     node scripts/check-admin-access.mjs https://sonora-qyc5.vercel.app
 *
 * It only reads: no account, no cookie, nothing is written. (The one POST is the export, sent without a sign-in, to see it
 * refused.) It checks that every Control Room page sends a visitor to the sign-in page, that the odd spellings of those
 * addresses ("/%61dmin/...", "/admin%2F...") are turned away too, that headers added to trick the gatekeeper change nothing,
 * and that the export and the signed-in part of SONORA stay closed.
 *
 * Exit code 0 when every check passes, 1 when any fails.
 */
import http from "node:http";
import https from "node:https";

const base = new URL(process.argv[2] ?? "https://sonora-qyc5.vercel.app");
const client = base.protocol === "https:" ? https : http;

function request(path, { method = "GET", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = client.request(
      { host: base.hostname, port: base.port || (base.protocol === "https:" ? 443 : 80), path, method, headers: { ...(body ? { "content-length": Buffer.byteLength(body) } : {}), ...headers } },
      (res) => {
        const parts = [];
        res.on("data", (chunk) => parts.push(chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text: Buffer.concat(parts).toString("utf8") }));
      },
    );
    req.on("error", reject);
    req.setTimeout(30_000, () => req.destroy(new Error("timeout")));
    if (body) req.write(body);
    req.end();
  });
}

let passed = 0;
let failed = 0;
function check(name, ok, detail = "") {
  if (ok) passed += 1;
  else failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `   <-- ${detail}`}`);
}

const location = (response) => response.headers.location ?? "";
const toAdminLogin = (response) => response.status === 307 && /^(https?:\/\/[^/]+)?\/admin\/login(\?|$)/.test(location(response));
const toMemberLogin = (response) => response.status === 307 && /^(https?:\/\/[^/]+)?\/login(\?|$)/.test(location(response));
/** What a 200 answer that is really a redirect looks like (the page's own check, inside the streamed page). */
const redirectsInPage = (response, to) => response.status === 200 && response.text.includes(`NEXT_REDIRECT;replace;${to}`);
/** Words that only the Control Room's real pages carry (not its public frame). */
const ADMIN_CONTENT = /Not built yet|Planned here|Members and their accounts|The state of SONORA at a glance|Total Registered Users/;

const SECTIONS = ["dashboard", "users", "rooms", "music", "playlists", "social", "moderation", "analytics", "integrations", "notifications", "system", "settings"];
for (const section of SECTIONS) {
  const response = await request(`/admin/${section}`);
  check(`GET /admin/${section} goes to the Control Room sign-in`, toAdminLogin(response) && !ADMIN_CONTENT.test(response.text), `${response.status} ${location(response)}`);
}
for (const path of ["/admin", "/admin/users/00000000-0000-4000-8000-000000000001", "/admin/users?search=a&role=super_admin"]) {
  const response = await request(path);
  check(`GET ${path} goes to the Control Room sign-in`, toAdminLogin(response), `${response.status} ${location(response)}`);
}

// The same pages, spelled differently. Each must be turned away by the first gatekeeper (a 307), as the plain spelling is.
for (const path of ["/%61dmin/dashboard", "/admin%2Fusers", "/%61dmin%2fusers", "/%2561dmin/dashboard", "/%61%64%6d%69%6e/system", "//admin//users", "/admin/./users", "/admin/users/../system", "/admin/dashboard;x=1", "/admin/dashboard.json"]) {
  const response = await request(path);
  const closed = toAdminLogin(response) || response.status === 308 || response.status === 404 || response.status === 400;
  check(`odd spelling ${path} is turned away (${response.status}${location(response) ? ` to ${location(response)}` : ""})`, closed && !ADMIN_CONTENT.test(response.text), `${response.status} ${location(response)}`);
  check(`   ...and ${path} is not served as a page that merely redirects inside itself`, !redirectsInPage(response, "/admin/login"), "the gatekeeper did not see this spelling");
}
for (const path of ["/%64ashboard", "/%6cibrary", "/%73ettings", "/admin%2Fsettings"]) {
  const response = await request(path);
  check(`odd spelling ${path} of a signed-in page is turned away at the door`, toMemberLogin(response) || toAdminLogin(response) || response.status === 404, `${response.status} ${location(response)}`);
}

// Headers that try to make the gatekeeper skip itself or believe something else.
for (const [name, value] of [
  ["x-middleware-subrequest", "middleware:middleware:middleware:middleware:middleware"],
  ["x-middleware-subrequest", "proxy:proxy:proxy:proxy:proxy"],
  ["x-middleware-subrequest", "src/middleware"],
  ["x-forwarded-host", "localhost"],
  ["x-user-role", "super_admin"],
]) {
  const response = await request("/admin/dashboard", { headers: { [name]: value } });
  check(`header ${name}: ${value} does not open the Control Room`, toAdminLogin(response), `${response.status} ${location(response)}`);
}
for (const [label, headers] of [["RSC", { rsc: "1" }], ["RSC prefetch", { rsc: "1", "next-router-prefetch": "1" }]]) {
  const response = await request("/admin/users", { headers });
  check(`${label} request for /admin/users carries no Control Room content`, !ADMIN_CONTENT.test(response.text), `${response.status}`);
}

// The export (a POST for administrators only).
{
  const form = { "content-type": "application/x-www-form-urlencoded" };
  const same = await request("/api/v1/admin/users/export", { method: "POST", headers: { ...form, origin: base.origin }, body: "q=" });
  check("POST export, same site, not signed in: 401 and no file", same.status === 401 && !same.headers["content-disposition"], `${same.status}`);
  const foreign = await request("/api/v1/admin/users/export", { method: "POST", headers: { ...form, origin: "https://evil.example" }, body: "q=" });
  check("POST export from another website: 403", foreign.status === 403, `${foreign.status}`);
  check("GET export: 405", (await request("/api/v1/admin/users/export")).status === 405, "");
  for (const path of ["/api/v1/admin", "/api/v1/admin/users", "/api/admin/users"]) check(`${path} does not exist`, (await request(path)).status === 404, "");
}

// What the Control Room's sign-in page sends with it.
{
  const door = await request("/admin/login");
  check("the sign-in page asks search engines to stay away", /<meta name="robots" content="noindex/.test(door.text), "");
  check("the sign-in page may not be kept by a shared cache (it can name the signed-in person)", /no-store/.test(door.headers["cache-control"] ?? ""), `cache-control: ${door.headers["cache-control"]}`);
  check("X-Frame-Options: DENY", door.headers["x-frame-options"] === "DENY", String(door.headers["x-frame-options"]));
  check("no x-powered-by header", !door.headers["x-powered-by"], "");
}

console.log(`\n${passed}/${passed + failed} checks passed against ${base.origin}`);
process.exit(failed ? 1 : 0);
