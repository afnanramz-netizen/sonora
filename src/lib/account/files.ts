import { z } from "zod";

/**
 * Removing a person's files before their account goes (Phase 12B).
 *
 * Supabase Storage does not let SQL delete files, so the app removes them through Storage with the
 * person's OWN login (the same rules that let them delete a picture apply). The database says which
 * files are theirs (public.my_storage_objects, migration 21); this also looks inside their own picture
 * folders and the folders of rooms they host for strays left by an old upload.
 *
 * Written against a small interface so it can be tested without Supabase.
 */
export const PAGE_SIZE = 500;
export const REMOVE_BATCH = 100;
/** A hard stop so a bug can never loop forever: 100 pages of 500 files. */
export const MAX_PAGES = 100;

export type FileBucket = "avatars" | "profile-covers" | "room-covers" | "chat-media";
const BUCKETS: readonly FileBucket[] = ["avatars", "profile-covers", "room-covers", "chat-media"];

const manifestSchema = z.object({
  hosted_room_ids: z.array(z.string().uuid()).default([]),
  objects: z.array(z.object({ bucket: z.enum(["avatars", "profile-covers", "room-covers", "chat-media"]), path: z.string().min(1).max(400) })).default([]),
});

type DbError = { code?: string; message?: string } | null;

export interface FileCleanupClient {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: DbError }>;
  storage: {
    from(bucket: string): {
      list(path: string, options: { limit: number; offset: number }): PromiseLike<{ data: { name: string; id?: string | null }[] | null; error: { message?: string } | null }>;
      remove(paths: string[]): PromiseLike<{ data: unknown; error: { message?: string } | null }>;
    };
  };
}

export type FileCleanupResult =
  | { readonly ok: true; readonly removed: number }
  | { readonly ok: false; readonly reason: "not_set_up" | "failed" };

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Every file of this person that Storage holds, removed. Any failure stops the whole thing (the account is then NOT deleted). */
export async function removeAccountFiles(client: FileCleanupClient, userId: string): Promise<FileCleanupResult> {
  const wanted = new Map<FileBucket, Set<string>>(BUCKETS.map((bucket) => [bucket, new Set<string>()]));
  const hosted = new Set<string>();

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data, error } = await client.rpc("my_storage_objects", { p_offset: page * PAGE_SIZE, p_limit: PAGE_SIZE });
    if (error) {
      const text = error.message ?? "";
      const missing = error.code === "PGRST202" || error.code === "42883" || text.includes("Could not find the function");
      return { ok: false, reason: missing ? "not_set_up" : "failed" };
    }
    const parsed = manifestSchema.safeParse(data);
    if (!parsed.success) return { ok: false, reason: "failed" };
    for (const id of parsed.data.hosted_room_ids) hosted.add(id);
    for (const object of parsed.data.objects) wanted.get(object.bucket)!.add(object.path);
    if (parsed.data.objects.length < PAGE_SIZE) break;
    if (page === MAX_PAGES - 1) return { ok: false, reason: "failed" };
  }

  // Strays: files in the person's own picture folders and in the cover folders of the rooms they host.
  const folders: { bucket: FileBucket; prefix: string }[] = [
    { bucket: "avatars", prefix: userId },
    { bucket: "profile-covers", prefix: userId },
    ...[...hosted].map((id) => ({ bucket: "room-covers" as const, prefix: id })),
  ];
  for (const { bucket, prefix } of folders) {
    for (let offset = 0; offset < PAGE_SIZE * MAX_PAGES; offset += 100) {
      const { data, error } = await client.storage.from(bucket).list(prefix, { limit: 100, offset });
      if (error) return { ok: false, reason: "failed" };
      const files = (data ?? []).filter((entry) => entry.id !== null && entry.id !== undefined);
      for (const file of files) wanted.get(bucket)!.add(`${prefix}/${file.name}`);
      if ((data ?? []).length < 100) break;
    }
  }

  let removed = 0;
  for (const bucket of BUCKETS) {
    for (const batch of chunk([...wanted.get(bucket)!], REMOVE_BATCH)) {
      const { error } = await client.storage.from(bucket).remove(batch);
      if (error) return { ok: false, reason: "failed" };
      removed += batch.length;
    }
  }
  return { ok: true, removed };
}
