/**
 * The browser keeps zod from probing for eval (so a Content-Security-Policy report is a real
 * problem, not noise), and the server does not change.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("browser-config", () => {
  it("switches the speed-up off when there is a window (a browser)", async () => {
    vi.stubGlobal("window", {});
    const { z } = await import("zod");
    z.config({ jitless: false });
    await import("@/lib/validation/browser-config");
    expect(z.config().jitless).toBe(true);
  });

  it("leaves the server alone", async () => {
    const { z } = await import("zod");
    z.config({ jitless: false });
    await import("@/lib/validation/browser-config");
    expect(z.config().jitless).toBe(false);
  });
});
