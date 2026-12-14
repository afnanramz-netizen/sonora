/**
 * The chat file and message routes, called as real route handlers with the
 * session, Supabase and Storage replaced by fakes. Proves the ORDER of checks
 * (set up, same site, signed in, input, then the database), that a refusal from
 * the database becomes a plain-words answer, that a file whose first bytes do not
 * match its type is thrown away, that links are short-lived, and that deleting a
 * message removes its files with the person's own login.
 */
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  configured: true,
  user: { id: "aaaaaaaa-0000-4000-8000-000000000001" } as { id: string } | null,
  rpc: {} as Record<string, (args: Record<string, unknown>) => { data?: unknown; error?: { message: string; code?: string } | null }>,
  calls: [] as { name: string; args: unknown }[],
  removed: [] as string[][],
  uploadTicket: { data: { signedUrl: "https://project.supabase.co/storage/v1/object/upload/sign/chat-media/p?token=t", token: "t", path: "p" }, error: null } as { data: { signedUrl: string; token?: string; path?: string } | null; error: unknown },
  signedUrl: { data: { signedUrl: "https://project.supabase.co/storage/v1/object/sign/chat-media/p?token=abc" }, error: null } as { data: { signedUrl: string } | null; error: unknown },
  signedUrlOptions: undefined as unknown,
  signedUrlSeconds: 0,
  removeError: null as unknown,
}));

vi.mock("@/config/env.public", () => ({
  isSupabaseConfigured: () => state.configured,
  getSupabasePublicConfig: () => ({ url: "https://project.supabase.co", publishableKey: "pk" }),
}));
vi.mock("@/config/env.server", () => ({ getChatConfig: () => ({ maxUploadBytes: 25 * 1024 * 1024 }) }));
vi.mock("@/lib/auth/session", () => ({ getAuthUser: async () => state.user }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    rpc: async (name: string, args: Record<string, unknown> = {}) => {
      state.calls.push({ name, args });
      const handler = state.rpc[name];
      if (!handler) return { data: null, error: { message: `no fake for ${name}` } };
      return handler(args);
    },
    storage: {
      from: (bucket: string) => {
        expect(bucket).toBe("chat-media");
        return {
          createSignedUploadUrl: async () => state.uploadTicket,
          createSignedUrl: async (_path: string, seconds: number, options?: unknown) => {
            state.signedUrlSeconds = seconds;
            state.signedUrlOptions = options;
            return state.signedUrl;
          },
          remove: async (paths: string[]) => {
            state.removed.push(paths);
            return { data: null, error: state.removeError };
          },
        };
      },
    },
  }),
}));

import { DELETE as deleteAttachment, GET as getAttachment, POST as completeAttachment } from "@/app/api/v1/chat/attachments/[attachmentId]/route";
import { POST as prepareAttachment } from "@/app/api/v1/chat/attachments/route";
import { DELETE as deleteMessage } from "@/app/api/v1/chat/messages/[messageId]/route";

const ID = "bbbbbbbb-0000-4000-8000-000000000002";
const ROOM = "cccccccc-0000-4000-8000-000000000003";
const HOST = "sonora.test";

function request(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(`http://${HOST}${path}`, {
    method,
    headers: { origin: `http://${HOST}`, "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const params = <T extends Record<string, string>>(value: T) => ({ params: Promise.resolve(value) });
const json = async (response: Response) => (await response.json()) as { ok: boolean; data?: Record<string, unknown>; error?: { code: string; message: string } };
const names = () => state.calls.map((call) => call.name);

beforeEach(() => {
  state.configured = true;
  state.user = { id: "aaaaaaaa-0000-4000-8000-000000000001" };
  state.rpc = {};
  state.calls = [];
  state.removed = [];
  state.uploadTicket = { data: { signedUrl: "https://project.supabase.co/storage/v1/object/upload/sign/chat-media/p?token=t", token: "t", path: "p" }, error: null };
  state.signedUrl = { data: { signedUrl: "https://project.supabase.co/storage/v1/object/sign/chat-media/p?token=abc" }, error: null };
  state.signedUrlOptions = undefined;
  state.signedUrlSeconds = 0;
  state.removeError = null;
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the order of checks", () => {
  const body = { roomId: ROOM, fileName: "photo.png", size: 1000 };

  it("answers 'not set up' before anything else when Supabase is not configured", async () => {
    state.configured = false;
    const response = await prepareAttachment(request("POST", "/api/v1/chat/attachments", body));
    expect(response.status).toBe(503);
    expect(names()).toEqual([]);
  });

  it("refuses a request that did not come from a SONORA page, before looking at the person", async () => {
    const response = await prepareAttachment(request("POST", "/api/v1/chat/attachments", body, { origin: "https://evil.example" }));
    expect(response.status).toBe(403);
    expect((await json(response)).error?.message).toMatch(/did not come from SONORA/);
    expect(names()).toEqual([]);
  });

  it("refuses a signed-out visitor, and never reaches the database", async () => {
    state.user = null;
    const response = await prepareAttachment(request("POST", "/api/v1/chat/attachments", body));
    expect(response.status).toBe(401);
    expect(names()).toEqual([]);
  });

  it("never lets the browser cache an answer", async () => {
    state.rpc.take_stale_attachments = () => ({ data: [] });
    state.rpc.prepare_attachment = () => ({ data: { id: ID, path: "room/x/y/z.png", kind: "image", fileName: "photo.png" } });
    const response = await prepareAttachment(request("POST", "/api/v1/chat/attachments", body));
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
});

describe("approving an upload", () => {
  const good = { roomId: ROOM, fileName: "photo.png", size: 1000 };

  it("rejects bad input before asking the database", async () => {
    const bad: unknown[] = [
      {},
      { fileName: "a.png", size: 10 }, // no room or conversation
      { roomId: ROOM, conversationId: ROOM, fileName: "a.png", size: 10 }, // both
      { roomId: "not-a-uuid", fileName: "a.png", size: 10 },
      { roomId: ROOM, fileName: 5, size: 10 },
      { roomId: ROOM, fileName: "a.png", size: "10" },
      { roomId: ROOM, fileName: "virus.exe", size: 10 },
      { roomId: ROOM, fileName: "a.svg", size: 10 },
      { roomId: ROOM, fileName: "a.png", size: 0 },
      { roomId: ROOM, fileName: "a.png", size: 26 * 1024 * 1024 },
    ];
    for (const item of bad) {
      const response = await prepareAttachment(request("POST", "/api/v1/chat/attachments", item));
      expect(response.status, JSON.stringify(item)).toBe(400);
    }
    expect(names()).toEqual([]);
    const garbage = await prepareAttachment(new NextRequest(`http://${HOST}/api/v1/chat/attachments`, { method: "POST", headers: { origin: `http://${HOST}` }, body: "{not json" }));
    expect(garbage.status).toBe(400);
    const huge = await prepareAttachment(request("POST", "/api/v1/chat/attachments", good, { "content-length": "100000" }));
    expect(huge.status).toBe(400);
  });

  it("returns an upload ticket for the approved path, and tidies up old uploads first", async () => {
    state.rpc.take_stale_attachments = () => ({ data: ["room/old/path.png"] });
    state.rpc.prepare_attachment = (args) => {
      expect(args).toMatchObject({ p_room_id: ROOM, p_conversation_id: null, p_file_name: "photo.png", p_mime: "image/png", p_size: 1000 });
      return { data: { id: ID, path: `room/${ROOM}/me/file.png`, kind: "image", fileName: "photo.png" } };
    };
    const response = await prepareAttachment(request("POST", "/api/v1/chat/attachments", good));
    expect(response.status).toBe(200);
    const result = await json(response);
    expect(result.data).toMatchObject({ attachmentId: ID, path: `room/${ROOM}/me/file.png`, mimeType: "image/png", kind: "image", fileName: "photo.png" });
    expect(String(result.data?.uploadUrl)).toContain("token=t");
    expect(names()).toEqual(["take_stale_attachments", "prepare_attachment"]);
    expect(state.removed).toEqual([["room/old/path.png"]]);
  });

  it("decides the type itself and ignores any type the browser claims", async () => {
    state.rpc.take_stale_attachments = () => ({ data: [] });
    state.rpc.prepare_attachment = (args) => {
      expect(args.p_mime).toBe("application/pdf");
      return { data: { id: ID, path: "room/a/b/c.pdf", kind: "document", fileName: "a.pdf" } };
    };
    const response = await prepareAttachment(request("POST", "/api/v1/chat/attachments", { roomId: ROOM, fileName: "a.pdf", size: 5, mimeType: "text/html" }));
    expect(response.status).toBe(200);
  });

  it("turns a refusal from the database into a plain answer", async () => {
    state.rpc.take_stale_attachments = () => ({ data: [] });
    const cases: [string, number, RegExp][] = [
      ["not_allowed", 403, /access/],
      ["not_friends", 403, /friends/],
      ["rate_limited", 429, /too fast/],
      ["room_closed", 409, /closed/],
      ["too_many_pending", 429, /uploads/],
    ];
    for (const [code, status, words] of cases) {
      state.rpc.prepare_attachment = () => ({ error: { message: code, code: "P0001" } });
      const response = await prepareAttachment(request("POST", "/api/v1/chat/attachments", good));
      expect(response.status, code).toBe(status);
      expect((await json(response)).error?.message, code).toMatch(words);
    }
    state.rpc.prepare_attachment = () => ({ error: { message: "Could not find the function public.prepare_attachment", code: "PGRST202" } });
    expect((await prepareAttachment(request("POST", "/api/v1/chat/attachments", good))).status).toBe(503);
  });

  it("withdraws the approval when no upload ticket can be made", async () => {
    state.rpc.take_stale_attachments = () => ({ data: [] });
    state.rpc.prepare_attachment = () => ({ data: { id: ID, path: "room/a/b/c.png", kind: "image", fileName: "photo.png" } });
    state.rpc.discard_attachment = () => ({ data: "room/a/b/c.png" });
    state.uploadTicket = { data: null, error: { message: "boom" } };
    const response = await prepareAttachment(request("POST", "/api/v1/chat/attachments", good));
    expect(response.status).toBe(500);
    expect(names()).toContain("discard_attachment");
  });
});

describe("checking a finished upload", () => {
  const complete = () => completeAttachment(request("POST", `/api/v1/chat/attachments/${ID}`), params({ attachmentId: ID }));
  const pending = (mimeType: string) => () => ({ data: { id: ID, path: "room/a/b/c.png", fileName: "x", mimeType, sizeBytes: 10 } });
  const serve = (bytes: Uint8Array, status = 206) => vi.stubGlobal("fetch", vi.fn(async () => new Response(bytes as unknown as BodyInit, { status })));
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

  it("marks the file ready when its first bytes match its type", async () => {
    state.rpc.get_pending_attachment = pending("image/png");
    state.rpc.complete_attachment = () => ({ data: { id: ID, fileName: "x", mimeType: "image/png", sizeBytes: 10 } });
    serve(png);
    const response = await complete();
    expect(response.status).toBe(200);
    expect(names()).toEqual(["get_pending_attachment", "complete_attachment"]);
    expect(state.removed).toEqual([]);
  });

  it("throws a file away when it is not what its type says (a program renamed .png)", async () => {
    state.rpc.get_pending_attachment = pending("image/png");
    state.rpc.discard_attachment = () => ({ data: "room/a/b/c.png" });
    serve(new TextEncoder().encode("MZ\u0090\u0000 this is a program"));
    const response = await complete();
    expect(response.status).toBe(400);
    expect((await json(response)).error?.message).toMatch(/isn't what its name says/);
    expect(names()).toEqual(["get_pending_attachment", "discard_attachment"]); // never marked ready
    expect(state.removed).toEqual([["room/a/b/c.png"]]);
  });

  it("also throws away a file whose size or type differs from what was approved", async () => {
    state.rpc.get_pending_attachment = pending("image/png");
    state.rpc.complete_attachment = () => ({ error: { message: "upload_mismatch", code: "22023" } });
    state.rpc.discard_attachment = () => ({ data: "room/a/b/c.png" });
    serve(png);
    const response = await complete();
    expect(response.status).toBe(409);
    expect(state.removed).toEqual([["room/a/b/c.png"]]);
  });

  it("asks to try again when the upload cannot be read yet, without discarding it", async () => {
    state.rpc.get_pending_attachment = pending("image/png");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 404 })));
    const response = await complete();
    expect(response.status).toBe(409);
    expect(names()).toEqual(["get_pending_attachment"]);
  });

  it("reads only the first bytes of a large file, even when the server ignores the range", async () => {
    state.rpc.get_pending_attachment = pending("video/mp4");
    state.rpc.complete_attachment = () => ({ data: { id: ID } });
    const big = new Uint8Array(1_000_000);
    big.set(new TextEncoder().encode("\u0000\u0000\u0000\u0018ftypisom"));
    const fetchFake = vi.fn(async () => new Response(big as unknown as BodyInit, { status: 200 }));
    vi.stubGlobal("fetch", fetchFake);
    expect((await complete()).status).toBe(200);
    expect(fetchFake).toHaveBeenCalledTimes(1);
    const init = (fetchFake.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((init.headers as Record<string, string>).Range).toBe("bytes=0-4095");
  });

  it("refuses someone else's upload and a malformed id", async () => {
    state.rpc.get_pending_attachment = () => ({ error: { message: "not_found", code: "P0002" } });
    expect((await complete()).status).toBe(404);
    const bad = await completeAttachment(request("POST", "/api/v1/chat/attachments/nope"), params({ attachmentId: "nope" }));
    expect(bad.status).toBe(404);
  });
});

describe("opening a file", () => {
  const open = (headers: Record<string, string> = {}) => getAttachment(request("GET", `/api/v1/chat/attachments/${ID}`, undefined, headers), params({ attachmentId: ID }));

  it("returns a short-lived link, inline for pictures", async () => {
    state.rpc.get_attachment_access = () => ({ data: { path: "room/a/b/c.png", fileName: "photo.png", mimeType: "image/png", sizeBytes: 10, kind: "image" } });
    const response = await open();
    expect(response.status).toBe(200);
    const result = await json(response);
    expect(String(result.data?.url)).toContain("token=abc");
    expect(state.signedUrlSeconds).toBe(300);
    expect(state.signedUrlOptions).toBeUndefined();
    expect(Number(result.data?.expiresAt) - Date.now()).toBeLessThanOrEqual(300_000);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("makes documents download under their own name", async () => {
    state.rpc.get_attachment_access = () => ({ data: { path: "room/a/b/c.pdf", fileName: "plan.pdf", mimeType: "application/pdf", sizeBytes: 10, kind: "document" } });
    await open();
    expect(state.signedUrlOptions).toEqual({ download: "plan.pdf" });
  });

  it("gives a person who may not see the file nothing, and no link is made", async () => {
    state.rpc.get_attachment_access = () => ({ error: { message: "not_found", code: "P0002" } });
    expect((await open()).status).toBe(404);
    expect(state.signedUrlSeconds).toBe(0);
  });

  it("asks for a signed-in person even though it only reads", async () => {
    state.user = null;
    expect((await open()).status).toBe(401);
    expect(names()).toEqual([]);
  });

  it("does not need the same-site header (a read), but a cross-site POST is still refused", async () => {
    state.rpc.get_attachment_access = () => ({ data: { path: "p", fileName: "a.png", mimeType: "image/png", sizeBytes: 1, kind: "image" } });
    expect((await open({ origin: "https://other.example" })).status).toBe(200);
    const post = await completeAttachment(request("POST", `/api/v1/chat/attachments/${ID}`, undefined, { origin: "https://other.example" }), params({ attachmentId: ID }));
    expect(post.status).toBe(403);
  });
});

describe("cancelling an upload", () => {
  it("discards the approval and removes the bytes", async () => {
    state.rpc.discard_attachment = () => ({ data: "room/a/b/c.png" });
    const response = await deleteAttachment(request("DELETE", `/api/v1/chat/attachments/${ID}`), params({ attachmentId: ID }));
    expect(response.status).toBe(200);
    expect(state.removed).toEqual([["room/a/b/c.png"]]);
  });
  it("is harmless when there is nothing to discard", async () => {
    state.rpc.discard_attachment = () => ({ data: null });
    const response = await deleteAttachment(request("DELETE", `/api/v1/chat/attachments/${ID}`), params({ attachmentId: ID }));
    expect(response.status).toBe(200);
    expect(state.removed).toEqual([]);
  });
});

describe("deleting a message", () => {
  const del = () => deleteMessage(request("DELETE", `/api/v1/chat/messages/${ID}`), params({ messageId: ID }));

  it("removes the message's files after the database allowed it", async () => {
    state.rpc.delete_message = () => ({ data: ["room/a/b/1.png", "room/a/b/2.pdf"] });
    const response = await del();
    expect(response.status).toBe(200);
    expect((await json(response)).data).toEqual({ files: 2, filesRemoved: true });
    expect(state.removed).toEqual([["room/a/b/1.png", "room/a/b/2.pdf"]]);
  });

  it("does not touch Storage when the database refuses", async () => {
    state.rpc.delete_message = () => ({ error: { message: "not_allowed", code: "42501" } });
    const response = await del();
    expect(response.status).toBe(403);
    expect(state.removed).toEqual([]);
  });

  it("says so when the files could not be cleaned up, instead of hiding it", async () => {
    state.rpc.delete_message = () => ({ data: ["room/a/b/1.png"] });
    state.removeError = { message: "storage down" };
    const response = await del();
    expect((await json(response)).data).toEqual({ files: 1, filesRemoved: false });
  });

  it("needs the same-site header and a signed-in person", async () => {
    expect((await deleteMessage(request("DELETE", `/api/v1/chat/messages/${ID}`, undefined, { origin: "https://evil.example" }), params({ messageId: ID }))).status).toBe(403);
    state.user = null;
    expect((await del()).status).toBe(401);
    expect(names()).toEqual([]);
  });
});
