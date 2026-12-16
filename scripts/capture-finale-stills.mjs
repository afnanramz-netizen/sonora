/**
 * Makes the four still pictures of the final scene (public/universe/finale-*.webp) by photographing the real
 * scene: the sound sculpture with the sound universe on, and what is left when it is off. Phones, data savers,
 * browsers without 3D and every page but the home page show them (the home page shows one while its 3D loads).
 * Run it again whenever the scene changes:
 *
 *     npm run dev            # or: npm run build && npm run start
 *     node scripts/capture-finale-stills.mjs http://127.0.0.1:3000
 *
 * It only loads the home page. It needs a computer with a graphics chip. It prints where the power control's
 * dial is in each picture: the page lays its button there (--dial-y in src/app/globals.css), so if a number has
 * changed, change it there too.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const base = process.argv[2] ?? "http://127.0.0.1:3000";
const out = new URL("../public/universe/", import.meta.url);
mkdirSync(out, { recursive: true });

/** What the page keeps clear above the scene (the header) and the height of the picture taken under it. */
const TOP = 80;
const HEIGHT = 1000;
const SHOTS = [
  // `save` is the width the picture is kept at: it is never shown larger than that.
  { name: "wide", width: 1600, save: 1280, quality: 0.72 },
  { name: "tall", width: 800, save: 800, quality: 0.76 },
];

const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu"] });
for (const shot of SHOTS) {
  const context = await browser.newContext({ viewport: { width: shot.width, height: TOP + HEIGHT + 260 }, reducedMotion: "reduce", colorScheme: "dark" });
  const page = await context.newPage();
  await page.goto(`${base}/`, { waitUntil: "load", timeout: 120_000 });
  const scene = page.locator("[data-finale]");
  await scene.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo({ top: document.querySelector("[data-finale]").getBoundingClientRect().top + window.scrollY, behavior: "instant" }));
  await page.waitForSelector('[data-finale-view="3d"]', { timeout: 90_000 });
  await page.addStyleTag({
    content: `header, nextjs-portal, .finale-brand, .finale-tools, .finale-hint, .finale-view { visibility: hidden !important } .finale-control { opacity: 0 !important } .finale-scene::before, .finale-scene::after { display: none !important }`,
  });
  // The camera fits the scene between the header and the brand's words. Make the window exactly as tall as the
  // header, the picture and those words together, so the picture holds all of the scene and nothing else.
  const words = await page.locator(".finale-brand").evaluate((element) => Math.round((element.offsetHeight + 12) / 8) * 8);
  await page.setViewportSize({ width: shot.width, height: TOP + HEIGHT + words });
  await page.evaluate(() => window.scrollTo({ top: document.querySelector("[data-finale]").getBoundingClientRect().top + window.scrollY, behavior: "instant" }));
  await page.waitForTimeout(3_500);

  for (const power of ["on", "off"]) {
    if (power === "off") {
      await page.locator(".finale-power").click({ force: true });
      await page.waitForFunction(() => document.querySelector("[data-finale]").dataset.phase === "1.000", null, { timeout: 30_000 });
      await page.waitForTimeout(1_500);
    }
    // The page above may still be settling into the new window: bring the scene's top to the top, until it stays.
    let box = await scene.boundingBox();
    for (let tries = 0; tries < 12 && Math.abs(box.y) > 0.5; tries++) {
      await page.evaluate(() => window.scrollTo({ top: document.querySelector("[data-finale]").getBoundingClientRect().top + window.scrollY, behavior: "instant" }));
      await page.waitForTimeout(500);
      box = await scene.boundingBox();
    }
    if (Math.abs(box.y) > 0.5) throw new Error(`the scene would not stay at the top of the window (${box.y}px)`);
    await page.waitForTimeout(1_200);
    const png = await page.screenshot({ clip: { x: 0, y: TOP, width: shot.width, height: HEIGHT } });
    const webp = await page.evaluate(
      async ([data, quality, width]) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = Math.round((image.height * width) / image.width);
        const context = canvas.getContext("2d");
        context.imageSmoothingQuality = "high";
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL("image/webp", quality).split(",")[1];
      },
      [png.toString("base64"), shot.quality, shot.save],
    );
    const bytes = Buffer.from(webp, "base64");
    const file = power === "on" ? `finale-${shot.name}.webp` : `finale-off-${shot.name}.webp`;
    writeFileSync(new URL(file, out), bytes);
    const dial = await scene.evaluate((element) => ({ y: parseFloat(element.style.getPropertyValue("--cy")), r: parseFloat(element.style.getPropertyValue("--cr")) }));
    console.log(`${file}: ${Math.round(bytes.length / 1024)} KB; dial centre at ${((dial.y - TOP) / HEIGHT).toFixed(3)} of the height, radius ${(dial.r / HEIGHT).toFixed(3)} of it`);
  }
  await context.close();
}
await browser.close();
