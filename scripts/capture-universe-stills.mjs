/**
 * Makes the two still pictures of the universe (public/universe/*.webp) by photographing the real scene. Phones,
 * data savers and browsers without 3D see them, and every visitor sees one while the 3D loads. Run it again
 * whenever the scene changes:
 *
 *     npm run dev            # or: npm run build && npm run start
 *     node scripts/capture-universe-stills.mjs http://127.0.0.1:3000
 *
 * It only loads the home page. It needs a computer with a graphics chip.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const base = process.argv[2] ?? "http://127.0.0.1:3000";
const out = new URL("../public/universe/", import.meta.url);
mkdirSync(out, { recursive: true });

const SHOTS = [
  // Landscape keeps the room the headline and names need (they are only made invisible).
  { file: "universe-wide.webp", width: 1440, height: 900, scale: 1.12, hide: "visibility: hidden", quality: 0.8 },
  // Portrait fills the whole frame: on a phone the text sits above and below the picture, not over it.
  // 0.7, not 0.8: this is the picture every phone downloads with the home page, which has a size budget
  // (tests/perf-lab). The difference cannot be seen; it is about 10 KB.
  { file: "universe-tall.webp", width: 800, height: 1000, scale: 1, hide: "display: none", quality: 0.7 },
];

const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu"] });
for (const shot of SHOTS) {
  const context = await browser.newContext({ viewport: { width: shot.width, height: shot.height }, deviceScaleFactor: shot.scale, reducedMotion: "reduce", colorScheme: "dark" });
  const page = await context.newPage();
  await page.goto(`${base}/`, { waitUntil: "load", timeout: 120_000 });
  await page.addStyleTag({
    content: `header, nextjs-portal, [data-universe-state] button { visibility: hidden !important } [data-universe-overlay] { ${shot.hide} !important } [data-universe-state] picture { display: none !important }`,
  });
  await page.waitForSelector('[data-universe-state="3d"]', { timeout: 90_000 });
  await page.waitForTimeout(3_500);
  const png = await page.locator("[data-universe-state]").screenshot();

  const webp = await page.evaluate(
    async ([data, quality]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      canvas.getContext("2d").drawImage(image, 0, 0);
      return canvas.toDataURL("image/webp", quality).split(",")[1];
    },
    [png.toString("base64"), shot.quality],
  );
  const bytes = Buffer.from(webp, "base64");
  writeFileSync(new URL(shot.file, out), bytes);
  console.log(`${shot.file}: ${Math.round(bytes.length / 1024)} KB`);
  await context.close();
}
await browser.close();
