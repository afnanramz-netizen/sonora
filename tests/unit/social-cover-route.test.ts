/**
 * The profile cover endpoint, called as a real route handler with the login and
 * storage replaced by fakes. Proves: the order of checks (same site, signed in,
 * then the file), that the file's own first bytes decide what it is, that it is
 * stored only in the person's own folder, that a failed save leaves nothing
 * behind, that the old cover is removed only after the new one is in place, and
 * that a server without the update says so plainly.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const USER = "aaaaaaaa-0000-4000-8000-000000000001";

const state = vi.hoisted(() => ({
  configured: true,
  user: { id: "aaaaaaaa-0000-4000-8000-000000000001" } as { id: string } | null,
  existing: null as string | null,
  readError: null as null | { code: string; message: string },
  updateError: null as null | { code: string; message: string },
  uploadError: null as null | { message: string },
  uploads: [] as { bucket: string; path: string; type: string | undefined; bytes: number }[],
  removed: [] as { bucket: string; paths: string[] }[],
  updates: [] as Record<string, unknown>[],
}));

vi.mock("@/config/env.public", () => ({ isSupabaseConfigured: () => state.configured, getSupabasePublicConfig: () => ({ url: "https://p.supabase.co", publishableKey: "pk" }) }));
vi.mock("@/lib/auth/session", () => ({ getAuthUser: async () => state.user }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => (state.readError ? { data: null, error: state.readError } : { data: { cover_path: state.existing }, error: null }) }) }),
      update: (values: Record<string, unknown>) => ({
        eq: async () => {
          state.updates.push(values);
          return { error: state.updateError };
        },
      }),
    }),
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, bytes: Uint8Array, options: { contentType?: string }) => {
          state.uploads.push({ bucket, path, type: options.contentType, bytes: bytes.length });
          return { error: state.uploadError };
        },
        remove: async (paths: string[]) => {
          state.removed.push({ bucket, paths });
          return { error: null };
        },
      }),
    },
  }),
}));

import { DELETE, POST } from "@/app/api/v1/profiles/me/cover/route";

const HOST = "sonora.test";
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0];
const WEBP = [0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50];
const GIF = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0];
const SVG = Array.from(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>"));

function upload(bytes: number[] | null, headers: Record<string, string> = {}, name = "cover.png") {
  const form = new FormData();
  if (bytes) form.set("file", new File([new Uint8Array(bytes)], name));
  return new NextRequest(`http://${HOST}/api/v1/profiles/me/cover`, { method: "POST", body: form, headers: { origin: `http://${HOST}`, ...headers } });
}
const remove = (headers: Record<string, string> = {}) => new NextRequest(`http://${HOST}/api/v1/profiles/me/cover`, { method: "DELETE", headers: { origin: `http://${HOST}`, ...headers } });
const body = async (response: Response) => (await response.json()) as { ok: boolean; data?: { coverUrl: string | null }; error?: { code: string; message: string } };

beforeEach(() => {
  state.configured = true;
  state.user = { id: USER };
  state.existing = null;
  state.readError = null;
  state.updateError = null;
  state.uploadError = null;
  state.uploads = [];
  state.removed = [];
  state.updates = [];
});

describe("the order of checks", () => {
  it("answers 'not set up' when accounts are not configured", async () => {
    state.configured = false;
    expect((await POST(upload(PNG))).status).toBe(503);
    expect((await DELETE(remove())).status).toBe(503);
    expect(state.uploads).toEqual([]);
  });

  it("refuses a request from another site, and a signed-out visitor, before looking at the file", async () => {
    expect((await POST(upload(PNG, { origin: "https://evil.example" }))).status).toBe(403);
    expect((await DELETE(remove({ origin: "https://evil.example" }))).status).toBe(403);
    state.user = null;
    expect((await POST(upload(PNG))).status).toBe(401);
    expect((await DELETE(remove())).status).toBe(401);
    expect(state.uploads).toEqual([]);
    expect(state.updates).toEqual([]);
  });
});

describe("the file", () => {
  it("is accepted when its first bytes say JPEG, PNG or WebP, whatever its name says", async () => {
    for (const [bytes, type, ext] of [[PNG, "image/png", "png"], [JPEG, "image/jpeg", "jpg"], [WEBP, "image/webp", "webp"]] as const) {
      state.uploads = [];
      const response = await POST(upload([...bytes], {}, "holiday.txt"));
      expect(response.status, ext).toBe(200);
      expect(state.uploads).toHaveLength(1);
      expect(state.uploads[0]).toMatchObject({ bucket: "profile-covers", type });
      expect(state.uploads[0]!.path).toMatch(new RegExp(`^${USER}/[0-9a-f-]{36}\\.${ext}$`));
    }
  });

  it("is refused when it is really something else, even if named like a picture", async () => {
    for (const [bytes, name] of [[GIF, "cover.png"], [SVG, "cover.png"], [[1, 2, 3, 4, 5, 6, 7, 8], "cover.jpg"], [[0x50, 0x4b, 3, 4], "cover.webp"]] as const) {
      const response = await POST(upload([...bytes], {}, name));
      expect(response.status, name).toBe(400);
      expect((await body(response)).error?.message).toMatch(/JPEG, PNG or WebP/);
    }
    expect(state.uploads).toEqual([]);
    expect(state.updates).toEqual([]);
  });

  it("is refused when it is missing, empty, or over 2 MB", async () => {
    for (const empty of [null, []]) {
      const response = await POST(upload(empty));
      expect(response.status).toBe(400);
      expect((await body(response)).error?.message).toBe("Choose a picture to upload.");
    }
    const big = new Array<number>(2 * 1024 * 1024 + 1).fill(0);
    big.splice(0, PNG.length, ...PNG);
    expect((await POST(upload(big))).status).toBe(400);
    expect((await POST(upload(PNG, { "content-length": String(10 * 1024 * 1024) }))).status).toBe(400);
    expect(state.uploads).toEqual([]);
  });

  it("is refused when the request is not an upload at all", async () => {
    const request = new NextRequest(`http://${HOST}/api/v1/profiles/me/cover`, { method: "POST", body: "not a form", headers: { origin: `http://${HOST}`, "content-type": "text/plain" } });
    expect((await POST(request)).status).toBe(400);
  });
});

describe("saving", () => {
  it("stores the file in the person's own folder, points the profile at it and answers with its public address", async () => {
    const response = await POST(upload(PNG));
    const result = await body(response);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const path = state.uploads[0]!.path;
    expect(state.updates).toEqual([{ cover_path: path }]);
    expect(result.data?.coverUrl).toBe(`https://p.supabase.co/storage/v1/object/public/profile-covers/${path}`);
  });

  it("removes the old cover only after the new one is saved, and only if it is in the person's own folder", async () => {
    state.existing = `${USER}/0b7e3c1a-5d2f-4c8e-9a61-3f4d5e6a7b8c.webp`;
    await POST(upload(PNG));
    expect(state.removed).toEqual([{ bucket: "profile-covers", paths: [state.existing] }]);

    state.removed = [];
    state.existing = "bbbbbbbb-0000-4000-8000-000000000002/0b7e3c1a-5d2f-4c8e-9a61-3f4d5e6a7b8c.webp";
    await POST(upload(PNG));
    expect(state.removed).toEqual([]);
  });

  it("leaves nothing behind when the profile cannot be updated", async () => {
    state.updateError = { code: "XX000", message: "boom with secret detail" };
    const response = await POST(upload(PNG));
    const result = await body(response);
    expect(response.status).toBe(500);
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(state.removed).toEqual([{ bucket: "profile-covers", paths: [state.uploads[0]!.path] }]);
  });

  it("keeps the old cover when the upload itself fails", async () => {
    state.existing = `${USER}/0b7e3c1a-5d2f-4c8e-9a61-3f4d5e6a7b8c.webp`;
    state.uploadError = { message: "network" };
    const response = await POST(upload(PNG));
    expect(response.status).toBe(503);
    expect(state.updates).toEqual([]);
    expect(state.removed).toEqual([]);
  });
});

describe("a server that has not had the update", () => {
  it("says covers are not available yet, and does not upload", async () => {
    state.readError = { code: "42703", message: "column profiles.cover_path does not exist" };
    for (const response of [await POST(upload(PNG)), await DELETE(remove())]) {
      expect(response.status).toBe(503);
      expect((await body(response)).error?.message).toBe("Cover pictures are not available yet on this server.");
    }
    expect(state.uploads).toEqual([]);
  });

  it("says the same when the storage place is missing", async () => {
    state.uploadError = { message: "Bucket not found" };
    const response = await POST(upload(PNG));
    expect(response.status).toBe(503);
    expect((await body(response)).error?.message).toBe("Cover pictures are not available yet on this server.");
  });
});

describe("removing the cover", () => {
  it("clears the profile and removes the file, and a missing cover is not an error", async () => {
    state.existing = `${USER}/0b7e3c1a-5d2f-4c8e-9a61-3f4d5e6a7b8c.jpg`;
    const response = await DELETE(remove());
    expect(response.status).toBe(200);
    expect((await body(response)).data).toEqual({ coverUrl: null });
    expect(state.updates).toEqual([{ cover_path: null }]);
    expect(state.removed).toEqual([{ bucket: "profile-covers", paths: [state.existing] }]);

    state.updates = [];
    state.removed = [];
    state.existing = null;
    expect((await DELETE(remove())).status).toBe(200);
    expect(state.removed).toEqual([]);
  });

  it("does not remove a file outside the person's folder, and does not hide a failed update", async () => {
    state.existing = "bbbbbbbb-0000-4000-8000-000000000002/0b7e3c1a-5d2f-4c8e-9a61-3f4d5e6a7b8c.jpg";
    await DELETE(remove());
    expect(state.removed).toEqual([]);
    state.updateError = { code: "XX000", message: "boom" };
    expect((await DELETE(remove())).status).toBe(500);
  });
});
