/**
 * What each page of the BUILT app can make a browser download (Phase 12D). Run after `npm run build`:
 *
 *     node scripts/bundle-report.mjs            a table, largest first
 *     node scripts/bundle-report.mjs --json     the same as JSON
 *
 * For every page, it reads the build's own list of the script files that page's client code lives in, adds the files every
 * page loads, and adds up their size AS SENT (gzip, which is close to what a browser downloads; the host may do slightly
 * better with brotli). It reads files only: it signs nobody in, starts nothing and changes nothing.
 *
 * Read it as an UPPER BOUND, not a measurement: it counts code that only loads when it is needed (a dialog, the 3D scene), because
 * the build lists it with the page. The measured, signed-out numbers for the public pages are in `npm run perf:lab`.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { gzipSync } from "node:zlib";

/**
 * Every browser script file (`static/chunks/....js`) a client-reference manifest names, once each, without a leading slash.
 * The build writes most names as a short prefix variable plus a file name (`p0+"1xpypofnlrdsy.js"`, with `p0 = "/_next/static/chunks/"`
 * declared at the top), so the prefixes are read first. Server-side files (`server/chunks/...`) are not downloaded by a browser and are skipped.
 */
export function extractChunks(manifestText) {
  const prefixes = {};
  for (const match of manifestText.matchAll(/\b(p\d+)\s*=\s*"([^"]*)"/g)) prefixes[match[1]] = match[2].replace(/^\/_next\//, "");
  const found = new Set();
  for (const match of manifestText.matchAll(/\b(p\d+)\+"([^"]+\.js)"/g)) {
    const path = (prefixes[match[1]] ?? "") + match[2];
    if (path.startsWith("static/chunks/")) found.add(path);
  }
  for (const match of manifestText.matchAll(/(?<!\+)["']\/?(?:_next\/)?(static\/chunks\/[^"'\s,\]]+\.js)/g)) found.add(match[1]);
  return [...found];
}

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (name === "page_client-reference-manifest.js") out.push(full);
  }
  return out;
}

export function routeOf(manifestPath, appDir) {
  const folder = relative(appDir, join(manifestPath, "..")).split("\\").join("/");
  const route = "/" + folder.split("/").filter((part) => !/^\(.*\)$/.test(part)).join("/");
  return route === "/" ? "/" : route.replace(/\/$/, "");
}

export function report(root) {
  const next = join(root, ".next");
  const gzipSizes = new Map();
  const sizeOf = (chunk) => {
    if (!gzipSizes.has(chunk)) {
      const file = join(next, chunk);
      gzipSizes.set(chunk, existsSync(file) ? gzipSync(readFileSync(file)).length : 0);
    }
    return gzipSizes.get(chunk);
  };
  const build = JSON.parse(readFileSync(join(next, "build-manifest.json"), "utf8"));
  const shared = [...(build.rootMainFiles ?? []), ...(build.polyfillFiles ?? [])].filter((file) => file.endsWith(".js"));
  const appDir = join(next, "server/app");
  const rows = walk(appDir).map((manifest) => {
    const chunks = extractChunks(readFileSync(manifest, "utf8"));
    const all = [...new Set([...shared, ...chunks])];
    const bytes = all.reduce((sum, chunk) => sum + sizeOf(chunk), 0);
    const own = chunks.filter((chunk) => !shared.includes(chunk));
    return { route: routeOf(manifest, appDir), files: all.length, gzipKb: Math.round(bytes / 102.4) / 10, ownKb: Math.round(own.reduce((sum, chunk) => sum + sizeOf(chunk), 0) / 102.4) / 10 };
  });
  rows.sort((a, b) => b.gzipKb - a.gzipKb);
  const sharedKb = Math.round(shared.reduce((sum, chunk) => sum + sizeOf(chunk), 0) / 102.4) / 10;
  return { sharedKb, shared: shared.length, rows };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = report(process.cwd());
  if (process.argv.includes("--json")) console.log(JSON.stringify(result, null, 2));
  else {
    console.log(`Files every page loads: ${result.shared} files, ${result.sharedKb} KB gzipped.\n`);
    console.log("| page | script files | all scripts reachable, KB gzipped | of which the page's own, KB |\n| --- | ---: | ---: | ---: |");
    for (const row of result.rows) console.log(`| ${row.route} | ${row.files} | ${row.gzipKb} | ${row.ownKb} |`);
  }
}
