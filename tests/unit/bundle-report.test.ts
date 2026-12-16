import { describe, expect, it } from "vitest";

import { extractChunks, routeOf } from "../../scripts/bundle-report.mjs";

describe("the bundle report's reading of the build", () => {
  const manifest = `(() => {
const p0 = "/_next/static/chunks/", p1 = "server/chunks/ssr/", p2 = "static/chunks/";
const s = [p0+"aaa.js",p1+"server-only._.js",p0+"bbb.js",p2+"ccc.js",p0+"aaa.js",p0+"style.css",p1+"static/chunks/not-a-browser-file.js"];
const m = {"x":"static/chunks/ddd.js"};
})();`;

  it("lists each browser script once, from prefix-plus-name and from plain paths, and skips server files, styles and repeats", () => {
    expect(extractChunks(manifest).sort()).toEqual(["static/chunks/aaa.js", "static/chunks/bbb.js", "static/chunks/ccc.js", "static/chunks/ddd.js"]);
  });

  it("copes with an empty or unrelated file", () => {
    expect(extractChunks("")).toEqual([]);
    expect(extractChunks("const x = 1;")).toEqual([]);
  });

  it("names a page's route from its folder, without the route-group folders", () => {
    const app = "/p/.next/server/app";
    expect(routeOf(`${app}/(app)/rooms/[roomId]/page_client-reference-manifest.js`, app)).toBe("/rooms/[roomId]");
    expect(routeOf(`${app}/(marketing)/page_client-reference-manifest.js`, app)).toBe("/");
    expect(routeOf(`${app}/(marketing)/privacy/page_client-reference-manifest.js`, app)).toBe("/privacy");
    expect(routeOf(`${app}/(auth)/login/page_client-reference-manifest.js`, app)).toBe("/login");
  });
});
