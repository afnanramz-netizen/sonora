import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { attempt, attemptWithin, SLOW_MESSAGE, UNREACHABLE_MESSAGE } from "@/lib/actions/attempt";
import type { ActionResult } from "@/types/result";

const ok = <T>(data: T): ActionResult<T> => ({ ok: true, data });

describe("attempt: a server action called from the browser always comes back with an answer", () => {
  it("passes an action's own answer through untouched, success or refusal", async () => {
    const fine: ActionResult<number> = { ok: true, data: 7 };
    const refused: ActionResult<number> = { ok: false, error: { code: "forbidden", message: "Only the host can do that." } };
    expect(await attempt(async () => fine)).toBe(fine);
    expect(await attempt(async () => refused)).toBe(refused);
  });

  it("turns a request that never arrived into an ordinary refusal the caller already handles", async () => {
    const result = await attempt<number>(async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(result).toEqual({ ok: false, error: { code: "unavailable", message: UNREACHABLE_MESSAGE } });
    expect(UNREACHABLE_MESSAGE).toMatch(/connection/);
  });

  it("does not swallow a redirect or a 'not found' the action asked for", async () => {
    const redirect = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login;307;" });
    await expect(
      attempt(async () => {
        throw redirect;
      }),
    ).rejects.toBe(redirect);
    const missing = Object.assign(new Error("NEXT_HTTP_ERROR_FALLBACK;404"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
    await expect(
      attempt(async () => {
        throw missing;
      }),
    ).rejects.toBe(missing);
  });

  it("is used wherever a page awaits a server action directly, so a dropped connection cannot leave a spinner running", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        // Plain .ts files too: a hook that runs a server action can leave a button disabled just as a page can.
        // ("use server" files call each other on the server, where there is no connection to drop.)
        else if (/\.tsx?$/.test(path) && !/^\s*"use server"/m.test(readFileSync(path, "utf8"))) files.push(path);
      }
    };
    walk("src/features");
    walk("src/components");
    const bare: string[] = [];
    for (const file of files) {
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, index) => {
          if (/await [a-zA-Z]+Action\(/.test(line) && !/attempt(Within)?\(/.test(line)) bare.push(`${file}:${index + 1}`);
        });
    }
    // The one exception returns a form state, not an action result, and runs inside React's own form handling.
    expect(bare).toEqual([expect.stringMatching(/src\/features\/auth\/components\/resend-verification\.tsx:\d+/)]);
  });
});

describe("attemptWithin", () => {
  afterEach(() => vi.useRealTimers());

  it("passes an answer straight through", async () => {
    await expect(attemptWithin(1000, async () => ok({ done: true }))).resolves.toEqual(ok({ done: true }));
  });

  it("answers for a request that fails, as attempt does", async () => {
    const result = await attemptWithin(1000, async () => {
      throw new TypeError("Load failed");
    });
    expect(result).toEqual({ ok: false, error: { code: "unavailable", message: UNREACHABLE_MESSAGE } });
  });

  it("answers for a request that never comes back, so a disabled button is released", async () => {
    vi.useFakeTimers();
    const waiting = attemptWithin(5000, () => new Promise<never>(() => {}));
    await vi.advanceTimersByTimeAsync(5000);
    await expect(waiting).resolves.toEqual({ ok: false, error: { code: "unavailable", message: SLOW_MESSAGE } });
  });
});

