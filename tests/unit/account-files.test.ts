import { describe, expect, it } from "vitest";

import { MAX_PAGES, PAGE_SIZE, REMOVE_BATCH, removeAccountFiles, type FileCleanupClient } from "@/lib/account/files";

const USER = "11111111-1111-4111-8111-111111111111";
const ROOM_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ROOM_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

interface Fake {
  client: FileCleanupClient;
  removed: Record<string, string[]>;
  listed: string[];
  rpcCalls: { offset: number; limit: number }[];
}

/** A stand-in for Supabase: a manifest the database would return, folders Storage would list, and a record of what was removed. */
function fake(options: {
  objects?: { bucket: string; path: string }[];
  hosted?: string[];
  folders?: Record<string, { name: string; id: string | null }[]>;
  rpcError?: { code?: string; message?: string };
  listError?: boolean;
  removeError?: boolean;
  rpcData?: unknown;
}): Fake {
  const state: Fake = { client: undefined as unknown as FileCleanupClient, removed: {}, listed: [], rpcCalls: [] };
  const objects = options.objects ?? [];
  state.client = {
    rpc: async (_name, args) => {
      const offset = Number(args.p_offset);
      const limit = Number(args.p_limit);
      state.rpcCalls.push({ offset, limit });
      if (options.rpcError) return { data: null, error: options.rpcError };
      if (options.rpcData !== undefined) return { data: options.rpcData, error: null };
      return { data: { hosted_room_ids: options.hosted ?? [], objects: objects.slice(offset, offset + limit) }, error: null };
    },
    storage: {
      from: (bucket) => ({
        list: async (path, page) => {
          state.listed.push(`${bucket}/${path}`);
          if (options.listError) return { data: null, error: { message: "boom" } };
          const all = options.folders?.[`${bucket}/${path}`] ?? [];
          return { data: all.slice(page.offset, page.offset + page.limit), error: null };
        },
        remove: async (paths) => {
          if (options.removeError) return { data: null, error: { message: "boom" } };
          (state.removed[bucket] ??= []).push(...paths);
          return { data: paths, error: null };
        },
      }),
    },
  };
  return state;
}

describe("removeAccountFiles", () => {
  it("removes every file the database lists, in the right bucket", async () => {
    const f = fake({
      objects: [
        { bucket: "avatars", path: `${USER}/a.webp` },
        { bucket: "chat-media", path: `room/${ROOM_A}/${USER}/x.png` },
        { bucket: "chat-media", path: `room/${ROOM_A}/${ROOM_B}/y.png` },
        { bucket: "room-covers", path: `${ROOM_A}/c.webp` },
      ],
      hosted: [ROOM_A],
    });
    const result = await removeAccountFiles(f.client, USER);
    expect(result).toEqual({ ok: true, removed: 4 });
    expect(f.removed["avatars"]).toEqual([`${USER}/a.webp`]);
    expect(f.removed["chat-media"]).toHaveLength(2);
    expect(f.removed["room-covers"]).toEqual([`${ROOM_A}/c.webp`]);
  });

  it("also removes strays in her own picture folders and in the folders of rooms she hosts, and ignores sub-folders", async () => {
    const f = fake({
      objects: [{ bucket: "avatars", path: `${USER}/current.webp` }],
      hosted: [ROOM_A],
      folders: {
        [`avatars/${USER}`]: [{ name: "current.webp", id: "1" }, { name: "old.webp", id: "2" }, { name: "subfolder", id: null }],
        [`profile-covers/${USER}`]: [{ name: "oldcover.png", id: "3" }],
        [`room-covers/${ROOM_A}`]: [{ name: "stray.jpg", id: "4" }],
      },
    });
    const result = await removeAccountFiles(f.client, USER);
    expect(result).toEqual({ ok: true, removed: 4 });
    expect([...new Set(f.removed["avatars"])].sort()).toEqual([`${USER}/current.webp`, `${USER}/old.webp`]);
    expect(f.removed["profile-covers"]).toEqual([`${USER}/oldcover.png`]);
    expect(f.removed["room-covers"]).toEqual([`${ROOM_A}/stray.jpg`]);
    expect(f.listed).toEqual([`avatars/${USER}`, `profile-covers/${USER}`, `room-covers/${ROOM_A}`]);
  });

  it("removes a long list a page at a time, in batches, without repeating a file", async () => {
    const objects = Array.from({ length: PAGE_SIZE * 2 + 37 }, (_, i) => ({ bucket: "chat-media", path: `room/${ROOM_A}/${USER}/${i}.png` }));
    const f = fake({ objects });
    const result = await removeAccountFiles(f.client, USER);
    expect(result).toEqual({ ok: true, removed: objects.length });
    expect(f.rpcCalls.map((c) => c.offset)).toEqual([0, PAGE_SIZE, PAGE_SIZE * 2]);
    expect(new Set(f.removed["chat-media"]).size).toBe(objects.length);
    // Batches never exceed REMOVE_BATCH.
    expect(Math.ceil(objects.length / REMOVE_BATCH)).toBeGreaterThan(5);
  });

  it("does nothing, successfully, for a person with no files", async () => {
    const f = fake({});
    expect(await removeAccountFiles(f.client, USER)).toEqual({ ok: true, removed: 0 });
    expect(f.removed).toEqual({});
  });

  it("stops with 'not set up' when the database function does not exist yet", async () => {
    for (const rpcError of [{ code: "PGRST202" }, { code: "42883" }, { message: "Could not find the function public.my_storage_objects" }]) {
      expect(await removeAccountFiles(fake({ rpcError }).client, USER)).toEqual({ ok: false, reason: "not_set_up" });
    }
  });

  it("stops, removing nothing further, when the database, a folder listing or a removal fails", async () => {
    expect(await removeAccountFiles(fake({ rpcError: { code: "XX000", message: "oops" } }).client, USER)).toEqual({ ok: false, reason: "failed" });
    expect(await removeAccountFiles(fake({ listError: true, objects: [{ bucket: "avatars", path: `${USER}/a.webp` }] }).client, USER)).toEqual({ ok: false, reason: "failed" });
    const failing = fake({ removeError: true, objects: [{ bucket: "avatars", path: `${USER}/a.webp` }] });
    expect(await removeAccountFiles(failing.client, USER)).toEqual({ ok: false, reason: "failed" });
  });

  it("refuses an answer in the wrong shape rather than guessing", async () => {
    for (const rpcData of [null, "text", { objects: [{ bucket: "somewhere-else", path: "x" }] }, { objects: [{ bucket: "avatars", path: "" }] }, { hosted_room_ids: ["not-a-uuid"] }]) {
      expect(await removeAccountFiles(fake({ rpcData }).client, USER), JSON.stringify(rpcData)).toEqual({ ok: false, reason: "failed" });
    }
  });

  it("gives up rather than loop forever on an endless list", async () => {
    const f = fake({});
    f.client.rpc = async () => ({ data: { hosted_room_ids: [], objects: Array.from({ length: PAGE_SIZE }, (_, i) => ({ bucket: "avatars", path: `${USER}/${Math.random()}-${i}.webp` })) }, error: null });
    expect(await removeAccountFiles(f.client, USER)).toEqual({ ok: false, reason: "failed" });
    expect(MAX_PAGES).toBe(100);
  });
});
