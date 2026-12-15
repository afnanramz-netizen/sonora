/**
 * The public status page says only true, current things and nothing about how the site is
 * configured. (It said untrue things for a long time: "nothing is connected to live audio or
 * voice", "no LiveKit token is issued yet". Phase 11 rewrote it.)
 */
import { describe, expect, it } from "vitest";

import { pendingEntries, readyEntries } from "@/config/foundation-status";

const all = [...readyEntries, ...pendingEntries];

describe("the status page content", () => {
  it("has working and limited entries, each complete and unique", () => {
    expect(readyEntries.length).toBeGreaterThanOrEqual(5);
    expect(pendingEntries.length).toBeGreaterThanOrEqual(3);
    expect(new Set(all.map((e) => e.id)).size).toBe(all.length);
    for (const entry of all) {
      expect(entry.title.length, entry.id).toBeGreaterThan(2);
      expect(entry.description.length, entry.id).toBeGreaterThan(20);
    }
  });

  it("no longer says anything from the foundation phase that stopped being true", () => {
    const text = JSON.stringify(all);
    for (const stale of [/nothing is connected/i, /sample content; nothing/i, /No LiveKit token/i, /Phase \d/, /not started/i, /Needs a licensed music provider/i]) {
      expect(text).not.toMatch(stale);
    }
  });

  it("reveals nothing about configuration, vendors' keys, hosts or secrets", () => {
    const text = JSON.stringify(all);
    for (const leak of [/SUPABASE/i, /Vercel/i, /\bkey\b/i, /secret/i, /env(ironment)?\b/i, /token/i, /\.env/i, /localhost/i, /https?:\/\//i]) {
      expect(text, String(leak)).not.toMatch(leak);
    }
  });

  it("does not promise capacity it has not measured", () => {
    const scale = pendingEntries.find((e) => e.id === "scale");
    expect(scale?.description).toMatch(/not been load tested/i);
    expect(JSON.stringify(all)).not.toMatch(/\bthousands\b|\bmillions\b|unlimited|scales? to/i);
  });
});
