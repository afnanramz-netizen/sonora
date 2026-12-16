/**
 * Regenerates SONORA's icon files from src/app/icon.svg (the brand mark). Run it only when the mark changes:
 *
 *     node scripts/make-icons.mjs
 *
 * It draws the SVG in the browser Playwright already installed for the browser tests (no extra dependency) and writes:
 *   src/app/favicon.ico          16, 32 and 48 pixels (PNG pictures inside an .ico file)
 *   src/app/apple-icon.png       180 pixels, on the dark brand colour (iPhones do not like transparency)
 *   public/icons/icon-192.png, icon-512.png            for the web manifest
 *   public/icons/icon-maskable-512.png                 with a safe margin, for round and squircle masks on Android
 */
import { readFileSync, writeFileSync } from "node:fs";

import { chromium } from "@playwright/test";

const svg = readFileSync("src/app/icon.svg", "utf8");
const BACKGROUND = "#080e13";

async function render(page, size, { background = null, padding = 0 } = {}) {
  await page.setViewportSize({ width: size, height: size });
  const inner = size - padding * 2;
  await page.setContent(
    `<style>html,body{margin:0;background:${background ?? "transparent"}}svg{position:absolute;left:${padding}px;top:${padding}px;width:${inner}px;height:${inner}px}</style>${svg}`,
  );
  return page.screenshot({ type: "png", omitBackground: background === null });
}

function ico(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // 1 = icon
  header.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length;
  const entries = images.map(({ size, data }) => {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt16LE(1, 4); // colour planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += data.length;
    return entry;
  });
  return Buffer.concat([header, ...entries, ...images.map((image) => image.data)]);
}

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
const favicon = [];
for (const size of [16, 32, 48]) favicon.push({ size, data: await render(page, size) });
writeFileSync("src/app/favicon.ico", ico(favicon));
writeFileSync("src/app/apple-icon.png", await render(page, 180, { background: BACKGROUND, padding: 14 }));
writeFileSync("public/icons/icon-192.png", await render(page, 192));
writeFileSync("public/icons/icon-512.png", await render(page, 512));
writeFileSync("public/icons/icon-maskable-512.png", await render(page, 512, { background: BACKGROUND, padding: 96 }));
await browser.close();
console.log("icons written");
