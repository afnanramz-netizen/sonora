import { describe, expect, it, vi } from "vitest";

import { FileLinkCache } from "@/features/messaging/file-links";

const link = (url: string, expiresAt: number) => ({ ok: true, data: { url, expiresAt, fileName: "a.png", mimeType: "image/png", sizeBytes: 5, kind: "image" } });

function setup() {
  let now = 1_000_000;
  const answers: unknown[] = [];
  const fetcher = vi.fn(async () => {
    const next = answers.shift();
    return new Response(JSON.stringify(next), { status: (next as { ok?: boolean })?.ok ? 200 : 403 });
  });
  const cache = new FileLinkCache(fetcher as never, () => now);
  return { cache, fetcher, answers, advance: (ms: number) => void (now += ms), now: () => now };
}

describe("signed file links", () => {
  it("asks once and reuses the link while it has more than half a minute left", async () => {
    const s = setup();
    s.answers.push(link("https://x/1", s.now() + 300_000));
    expect((await s.cache.get("a")).url).toBe("https://x/1");
    s.advance(200_000);
    expect((await s.cache.get("a")).url).toBe("https://x/1");
    expect(s.fetcher).toHaveBeenCalledTimes(1);
    expect((s.fetcher.mock.calls[0] as unknown as [string])[0]).toBe("/api/v1/chat/attachments/a");
  });

  it("gets a new link shortly before the old one runs out", async () => {
    const s = setup();
    s.answers.push(link("https://x/1", s.now() + 300_000), link("https://x/2", s.now() + 600_000));
    await s.cache.get("a");
    s.advance(280_000);
    expect((await s.cache.get("a")).url).toBe("https://x/2");
    expect(s.fetcher).toHaveBeenCalledTimes(2);
  });

  it("shares one request between parts of the screen asking at the same moment", async () => {
    const s = setup();
    s.answers.push(link("https://x/1", s.now() + 300_000));
    const [a, b] = await Promise.all([s.cache.get("a"), s.cache.get("a")]);
    expect(a).toBe(b);
    expect(s.fetcher).toHaveBeenCalledTimes(1);
  });

  it("keeps links for different files apart, and asks again after a refusal", async () => {
    const s = setup();
    s.answers.push({ ok: false, error: { code: "not_found", message: "That file is no longer available." } }, link("https://x/b", s.now() + 300_000), link("https://x/a", s.now() + 300_000));
    await expect(s.cache.get("a")).rejects.toMatchObject({ status: 403, message: "That file is no longer available." });
    expect((await s.cache.get("b")).url).toBe("https://x/b");
    expect((await s.cache.get("a")).url).toBe("https://x/a");
  });

  it("forgets a link on request", async () => {
    const s = setup();
    s.answers.push(link("https://x/1", s.now() + 300_000), link("https://x/2", s.now() + 300_000));
    await s.cache.get("a");
    s.cache.forget("a");
    expect((await s.cache.get("a")).url).toBe("https://x/2");
  });
});
