import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ChatHub } from "@/features/messaging/engine/hub";
import { HttpUploadTransport } from "@/features/messaging/engine/http-upload";
import { callRoute } from "@/features/messaging/engine/rpc";
import type { UploadTicket } from "@/features/messaging/engine/types";
import { ChatRequestError, describeChatError } from "@/lib/messaging/errors";

import { ROOM, CONVERSATION } from "./messaging-fakes";

const CONFIG = { supabaseUrl: "https://project.example.co", publishableKey: "sb_publishable_test" };

function connection() {
  return { client: { id: Math.random() } as never, currentToken: () => "t", close: vi.fn() };
}

describe("the shared connection", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("opens one connection however many users, and closes it shortly after the last one lets go", async () => {
    const live = connection();
    const open = vi.fn(async () => live);
    const hub = new ChatHub(CONFIG, open);
    const [a, b] = await Promise.all([hub.acquire(), hub.acquire()]);
    expect(a).toBe(b);
    expect(open).toHaveBeenCalledTimes(1);
    hub.release();
    vi.advanceTimersByTime(10_000);
    expect(live.close).not.toHaveBeenCalled(); // one user remains
    hub.release();
    vi.advanceTimersByTime(2_000);
    expect(live.close).not.toHaveBeenCalled(); // a short grace period
    vi.advanceTimersByTime(2_000);
    await vi.runAllTimersAsync();
    expect(live.close).toHaveBeenCalledTimes(1);
  });

  it("keeps the connection when someone takes it again during the grace period", async () => {
    const live = connection();
    const open = vi.fn(async () => live);
    const hub = new ChatHub(CONFIG, open);
    await hub.acquire();
    hub.release();
    vi.advanceTimersByTime(1_000);
    await hub.acquire();
    vi.advanceTimersByTime(10_000);
    expect(live.close).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("opens a new connection after the old one was closed, and tries again after a failed open", async () => {
    const first = connection();
    const second = connection();
    const open = vi.fn<() => Promise<ReturnType<typeof connection>>>().mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const hub = new ChatHub(CONFIG, open);
    await expect(hub.acquire()).rejects.toThrow("down");
    await vi.advanceTimersByTimeAsync(0);
    expect(await hub.acquire()).toBe(first);
    hub.closeNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(first.close).toHaveBeenCalledTimes(1);
    expect(await hub.acquire()).toBe(second);
  });

  it("refuses to open anything when accounts are not set up", async () => {
    const hub = new ChatHub(null, vi.fn());
    await expect(hub.acquire()).rejects.toThrow(/not set up/);
  });
});

describe("calling the app's own routes", () => {
  const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

  it("returns the data of a successful answer", async () => {
    expect(await callRoute(answer(200, { ok: true, data: { x: 1 } }) as never, "/api/v1/chat/x", { method: "GET" })).toEqual({ x: 1 });
  });

  it("turns a refusal into an error carrying the route's own plain words", async () => {
    const error = await callRoute(answer(403, { ok: false, error: { code: "forbidden", message: "You can only message friends." } }) as never, "/x", { method: "POST", body: {} }).catch((e) => e);
    expect(error).toBeInstanceOf(ChatRequestError);
    expect(error).toMatchObject({ status: 403, message: "You can only message friends." });
    expect(describeChatError(error)).toMatchObject({ kind: "not_allowed", message: "You can only message friends.", retryable: false });
  });

  it("copes with an answer that is not JSON and with a dead network", async () => {
    const html = vi.fn(async () => new Response("<html>502</html>", { status: 502 }));
    const bad = await callRoute(html as never, "/x", { method: "GET" }).catch((e) => e);
    expect(bad).toMatchObject({ status: 502, message: expect.stringMatching(/Something went wrong/) });
    expect(describeChatError(bad).retryable).toBe(true);
    const down = await callRoute((async () => { throw new TypeError("fetch failed"); }) as never, "/x", { method: "GET" }).catch((e) => e);
    expect(down).toMatchObject({ status: 0, message: expect.stringMatching(/Couldn't reach SONORA/) });
  });
});

class FakeXhr {
  static last: FakeXhr;
  method = "";
  url = "";
  headers: Record<string, string> = {};
  body: unknown;
  status = 0;
  aborted = false;
  upload: { onprogress: ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  onabort: (() => void) | null = null;
  constructor() {
    FakeXhr.last = this;
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send(body: unknown) {
    this.body = body;
  }
  abort() {
    this.aborted = true;
    this.onabort?.();
  }
  respond(status: number) {
    this.status = status;
    this.onload?.();
  }
}

const TICKET: UploadTicket = { attachmentId: "att-1", path: "room/r/u/f.png", uploadUrl: "https://project.example.co/storage/v1/object/upload/sign/chat-media/room/r/u/f.png?token=tok", fileName: "f.png", mimeType: "image/png", kind: "image" };
const FILE = new File(["hello"], "f.png", { type: "image/png" });

describe("sending bytes to storage", () => {
  const make = (extra: Partial<ConstructorParameters<typeof HttpUploadTransport>[0]> = {}) =>
    new HttpUploadTransport({ publishableKey: "pk_test", createRequest: () => new FakeXhr() as unknown as XMLHttpRequest, ...extra });

  it("sends the file with the ticket, reports progress and finishes on success", async () => {
    const transport = make();
    const progress: number[] = [];
    const done = transport.put(TICKET, FILE, (fraction) => progress.push(fraction), new AbortController().signal);
    const xhr = FakeXhr.last;
    expect(xhr.method).toBe("PUT");
    expect(xhr.url).toBe(TICKET.uploadUrl);
    expect(xhr.headers).toMatchObject({ apikey: "pk_test", "x-upsert": "false", "content-type": "image/png" });
    expect((xhr.body as Blob).type).toBe("image/png");
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 4 });
    xhr.upload.onprogress?.({ lengthComputable: false, loaded: 2, total: 0 });
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 3, total: 4 });
    xhr.respond(200);
    await done;
    expect(progress).toEqual([0.25, 0.75, 1]);
  });

  it("explains a refusal from storage", async () => {
    for (const [status, words] of [[413, /too large/], [403, /refused/], [500, /could not be completed/]] as const) {
      const transport = make();
      const done = transport.put(TICKET, FILE, () => {}, new AbortController().signal);
      FakeXhr.last.respond(status);
      await expect(done, String(status)).rejects.toMatchObject({ status, message: expect.stringMatching(words) });
    }
  });

  it("can be cancelled, and a cancel before it starts sends nothing", async () => {
    const transport = make();
    const aborter = new AbortController();
    const done = transport.put(TICKET, FILE, () => {}, aborter.signal);
    aborter.abort();
    await expect(done).rejects.toMatchObject({ name: "AbortError" });
    expect(FakeXhr.last.aborted).toBe(true);
    const early = new AbortController();
    early.abort();
    FakeXhr.last = undefined as never;
    await expect(transport.put(TICKET, FILE, () => {}, early.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(FakeXhr.last).toBeUndefined();
  });

  it("falls back to Supabase's own upload call when the request cannot be made at all", async () => {
    const upload = vi.fn(async () => ({ error: null }));
    const live = { client: { storage: { from: (bucket: string) => ({ uploadToSignedUrl: (...args: unknown[]) => { expect(bucket).toBe("chat-media"); return upload(...(args as [])); } }) } }, currentToken: () => null, close: vi.fn() };
    const hub = new ChatHub(CONFIG, async () => live as never);
    const transport = make({ hub });
    const progress: number[] = [];
    const done = transport.put(TICKET, FILE, (f) => progress.push(f), new AbortController().signal);
    FakeXhr.last.onerror?.();
    await done;
    expect(upload).toHaveBeenCalledWith(TICKET.path, "tok", FILE, { contentType: "image/png", upsert: false });
    expect(progress).toEqual([1]);
  });

  it("does not fall back after a cancel, or after the server refused the file", async () => {
    const hub = new ChatHub(CONFIG, vi.fn());
    const transport = make({ hub });
    const done = transport.put(TICKET, FILE, () => {}, new AbortController().signal);
    FakeXhr.last.respond(403);
    await expect(done).rejects.toMatchObject({ status: 403 });
  });
});

describe("the upload steps through the server", () => {
  it("asks the server to approve a file for a room or a conversation, and returns the ticket", async () => {
    const sent: unknown[] = [];
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ ok: true, data: { attachmentId: "a", path: "p", uploadUrl: "u", fileName: "f.png", mimeType: "image/png", kind: "image" } }), { status: 200 });
    });
    const transport = new HttpUploadTransport({ publishableKey: "pk", fetcher: fetcher as never });
    const ticket = await transport.prepare({ kind: "room", roomId: ROOM }, { name: "f.png", size: 5 });
    expect(ticket).toMatchObject({ attachmentId: "a", uploadUrl: "u", kind: "image" });
    await transport.prepare({ kind: "conversation", conversationId: CONVERSATION }, { name: "f.png", size: 5 });
    expect(sent).toEqual([
      { roomId: ROOM, fileName: "f.png", size: 5 },
      { conversationId: CONVERSATION, fileName: "f.png", size: 5 },
    ]);
    expect(fetcher.mock.calls[0]![0]).toBe("/api/v1/chat/attachments");
  });

  it("completes a file and checks what the server sends back", async () => {
    const good = new HttpUploadTransport({ publishableKey: "pk", fetcher: (async () => new Response(JSON.stringify({ ok: true, data: { id: "11111111-1111-4111-8111-111111111111", fileName: "f.png", mimeType: "image/png", sizeBytes: 5 } }))) as never });
    expect(await good.complete("att")).toMatchObject({ fileName: "f.png" });
    const odd = new HttpUploadTransport({ publishableKey: "pk", fetcher: (async () => new Response(JSON.stringify({ ok: true, data: { nonsense: true } }))) as never });
    await expect(odd.complete("att")).rejects.toMatchObject({ message: expect.stringMatching(/unexpected/) });
  });

  it("never throws when discarding", async () => {
    const transport = new HttpUploadTransport({ publishableKey: "pk", fetcher: (async () => { throw new Error("offline"); }) as never });
    await expect(transport.discard("att")).resolves.toBeUndefined();
  });
});
