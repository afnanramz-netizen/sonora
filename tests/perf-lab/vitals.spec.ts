import { mkdirSync, writeFileSync } from "node:fs";

import { chromium, test, type Browser, type Page } from "@playwright/test";

/**
 * Page-speed measurements, signed out (Phase 12D). See playwright.perf.config.ts for what this is and is not.
 *
 * Four pretend devices:
 *   desktop:          a 1280 by 800 window using this computer's real graphics chip (Apple's, through Chromium's "angle metal"),
 *                     no slowing down. This is the closest the lab gets to a normal laptop.
 *   desktop-software: the same, but the 3D drawing is done by the processor (what a plain headless browser does, and what a
 *                     computer with no graphics chip would do). Pessimistic for the pages that draw the 3D scene.
 *   desktop-no3d:     the same with 3D switched off in the browser (the still picture stays), to separate the cost of the page
 *                     from the cost of the scene.
 *   phone:            390 by 844, a touch device, the processor slowed 4 times and the network set to "slow 4G"
 *                     (about 1.6 Mbit/s down, 750 kbit/s up, 150 ms round trip: the settings Lighthouse uses for a mid-range phone).
 *                     The phone never loads the 3D scene (src/components/three/scene-policy.ts).
 */
type Device = "desktop" | "desktop-software" | "desktop-no3d" | "phone";
const ALL_PAGES = ["/", "/login", "/signup", "/status", "/privacy", "/cookies"];
const PROFILES: { device: Device; args: string[]; pages: string[] }[] = [
  { device: "desktop", args: ["--use-angle=metal", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"], pages: ALL_PAGES },
  { device: "desktop-software", args: [], pages: ["/", "/login", "/status"] },
  { device: "desktop-no3d", args: ["--disable-3d-apis"], pages: ["/", "/login", "/status"] },
  { device: "phone", args: [], pages: ALL_PAGES },
];
const RUNS = Number(process.env.PERF_RUNS ?? 5);
const ONLY = process.env.PERF_DEVICES?.split(",");
const ONLY_PAGES = process.env.PERF_PAGES?.split(",");
const SLOW_4G = { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 };

interface Run {
  ttfb: number;
  fcp: number;
  lcp: number;
  cls: number;
  tbt: number;
  longest: number;
  inp: number;
  /** How long the first click took when it came 0.3 s after the page finished loading: the moment the 3D scene would be starting. */
  earlyClick: number;
  bytes: Record<string, number>;
  requests: number;
  biggest: { name: string; kb: number }[];
}

const INIT = `
  window.__perf = { lcp: 0, cls: 0, fcp: 0, tasks: [], events: [] };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__perf.lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__perf.cls += e.value; }).observe({ type: "layout-shift", buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__perf.tasks.push([e.startTime, e.duration]); }).observe({ type: "longtask", buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === "first-contentful-paint") window.__perf.fcp = e.startTime; }).observe({ type: "paint", buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.interactionId) window.__perf.events.push(e.duration); }).observe({ type: "event", durationThreshold: 16, buffered: true }); } catch {}
`;

const kind = (name: string, type: string) => (/\.css(\?|$)/.test(name) ? "css" : /\.(woff2?|ttf|otf)(\?|$)/.test(name) ? "font" : type === "img" || /\.(png|jpe?g|webp|avif|gif|svg|ico)(\?|$)/.test(name) ? "image" : /\.js(\?|$)/.test(name) || type === "script" ? "js" : "other");

async function measureOnce(browser: Browser, path: string, device: Device): Promise<Run> {
  const context = await browser.newContext(
    device === "phone"
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, reducedMotion: "no-preference" }
      : { viewport: { width: 1280, height: 800 }, reducedMotion: "no-preference" },
  );
  const page: Page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  if (device === "phone") {
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", SLOW_4G);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  }
  await page.addInitScript(INIT);
  await page.goto(path, { waitUntil: "load" });
  // An early click, soon after the page says it has loaded: what a person who is quick on the mouse feels while the page is still starting up.
  await page.waitForTimeout(300);
  const early = page.getByRole("button").first();
  if (await early.isVisible().catch(() => false)) await early.click({ timeout: 5000 }).catch(() => undefined);
  await page.waitForTimeout(400);
  const earlyClick = await page.evaluate(() => ((window as unknown as { __perf: { events: number[] } }).__perf.events[0] ?? 0));
  // Let late work (hydration, images, the 3D scene) finish, and let the page settle before reading.
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(device === "phone" ? 6000 : 3000);

  // One real click, to see how quickly the page answers: the first button that is not a link.
  const button = page.getByRole("button").first();
  if (await button.isVisible().catch(() => false)) {
    await button.click({ timeout: 5000 }).catch(() => undefined);
    await page.waitForTimeout(600);
  }

  const result = await page.evaluate(() => {
    const w = window as unknown as { __perf: { lcp: number; cls: number; fcp: number; tasks: [number, number][]; events: number[] } };
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
    const resources = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
    return {
      ttfb: nav.responseStart,
      perf: w.__perf,
      resources: resources.map((r) => ({ name: r.name.replace(location.origin, ""), type: r.initiatorType, transfer: r.transferSize, body: r.decodedBodySize })),
      doc: { transfer: nav.transferSize },
    };
  });
  await context.close();

  const fcp = result.perf.fcp;
  const tasks = result.perf.tasks.filter(([start]) => start >= fcp);
  const tbt = tasks.reduce((sum, [, duration]) => sum + Math.max(0, duration - 50), 0);
  const bytes: Record<string, number> = { html: result.doc.transfer, js: 0, css: 0, image: 0, font: 0, other: 0 };
  for (const r of result.resources) bytes[kind(r.name, r.type)] = (bytes[kind(r.name, r.type)] ?? 0) + r.transfer;
  const biggest = [...result.resources].sort((a, b) => b.transfer - a.transfer).slice(0, 4).map((r) => ({ name: r.name.slice(0, 70), kb: Math.round(r.transfer / 102.4) / 10 }));
  return {
    ttfb: result.ttfb,
    fcp,
    lcp: result.perf.lcp,
    cls: result.perf.cls,
    tbt,
    longest: Math.max(0, ...result.perf.tasks.map(([, d]) => d)),
    inp: Math.max(0, ...result.perf.events),
    earlyClick,
    bytes,
    requests: result.resources.length + 1,
    biggest,
  };
}

/**
 * Budgets: the lab fails when a page gets clearly heavier or slower than it was measured to be on 2026-12-16. They are generous
 * (the phone pages were measured at about 40 percent of the time budget and 80 percent of the size budget) so noise does not fail them,
 * and they only cover what the lab can judge honestly: the phone profile (no 3D scene) and the pages without a 3D scene. The landing page
 * on a desktop is REPORTED but not budgeted: its 3D scene is what the numbers are about, and a lab cannot tell what a real graphics chip does.
 */
const BUDGETS = {
  phone: { lcp: 2500, cls: 0.1, tbt: 300, jsKb: 350, totalKb: 500 },
  textDesktop: { lcp: 1000, cls: 0.1, tbt: 100, jsKb: 350, totalKb: 500 },
};
const TEXT_PAGES = ["/status", "/privacy", "/cookies"];

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
const worst = (values: number[]) => Math.max(...values);
const kb = (n: number) => Math.round(n / 102.4) / 10;
const ms = (n: number) => Math.round(n);

test("lab page speed, signed out", async () => {
  const rows: string[] = [];
  const overBudget: string[] = [];
  const json: Record<string, unknown> = { runs: RUNS, measuredAt: new Date().toISOString(), pages: {} as Record<string, unknown> };
  for (const profile of PROFILES.filter((p) => !ONLY || ONLY.includes(p.device))) {
    const browser = await chromium.launch({ args: profile.args });
    json.browser = browser.version();
    const device = profile.device;
    for (const path of profile.pages.filter((p) => !ONLY_PAGES || ONLY_PAGES.includes(p))) {
      const runs: Run[] = [];
      for (let i = 0; i < RUNS; i += 1) runs.push(await measureOnce(browser, path, device));
      const col = (pick: (r: Run) => number) => ({ median: median(runs.map(pick)), worst: worst(runs.map(pick)) });
      const lcp = col((r) => r.lcp);
      const fcp = col((r) => r.fcp);
      const cls = col((r) => r.cls);
      const tbt = col((r) => r.tbt);
      const inp = col((r) => r.inp);
      const early = col((r) => r.earlyClick);
      const ttfb = col((r) => r.ttfb);
      const total = (r: Run) => r.bytes.js! + r.bytes.css! + r.bytes.image! + r.bytes.font! + r.bytes.html! + r.bytes.other!;
      const mid = runs[Math.floor(runs.length / 2)]!;
      rows.push(
        `| ${device} | ${path} | ${ms(ttfb.median)} | ${ms(fcp.median)} | ${ms(lcp.median)} (${ms(lcp.worst)}) | ${cls.median.toFixed(3)} (${cls.worst.toFixed(3)}) | ${ms(tbt.median)} (${ms(tbt.worst)}) | ${ms(early.median)} (${ms(early.worst)}) | ${ms(inp.median)} | ${kb(median(runs.map((r) => r.bytes.js!)))} | ${kb(median(runs.map((r) => r.bytes.css!)))} | ${kb(median(runs.map((r) => r.bytes.image!)))} | ${kb(median(runs.map((r) => r.bytes.font!)))} | ${kb(median(runs.map(total)))} | ${mid.requests} |`,
      );
      const budget = device === "phone" ? BUDGETS.phone : device === "desktop" && TEXT_PAGES.includes(path) ? BUDGETS.textDesktop : null;
      if (budget) {
        const jsKb = kb(median(runs.map((r) => r.bytes.js!)));
        const totalKb = kb(median(runs.map(total)));
        const checks: [string, number, number][] = [["LCP ms", lcp.median, budget.lcp], ["CLS", cls.median, budget.cls], ["blocked ms", tbt.median, budget.tbt], ["JS KB", jsKb, budget.jsKb], ["total KB", totalKb, budget.totalKb]];
        for (const [label, value, limit] of checks) if (value > limit) overBudget.push(`${device} ${path}: ${label} ${Math.round(value * 1000) / 1000} is over the budget of ${limit}`);
      }
      (json.pages as Record<string, unknown>)[`${device} ${path}`] = { ttfb, fcp, lcp, cls, tbt, inp, totalKb: kb(median(runs.map(total))), jsKb: kb(median(runs.map((r) => r.bytes.js!))), requests: mid.requests, biggest: mid.biggest };
    }
    await browser.close();
  }
  const header = [
    "| device | page | TTFB ms | FCP ms | LCP ms (worst) | CLS (worst) | blocked ms, TBT (worst) | early click ms | click ms | JS KB | CSS KB | images KB | fonts KB | total KB | requests |",
    "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
  ];
  const text = [...header, ...rows].join("\n");
  console.log(`\n${text}\n`);
  mkdirSync("test-results/perf", { recursive: true });
  writeFileSync("test-results/perf/vitals.md", text);
  writeFileSync("test-results/perf/vitals.json", JSON.stringify(json, null, 2));
  if (overBudget.length > 0) throw new Error(`Over budget:\n  - ${overBudget.join("\n  - ")}`);
});
