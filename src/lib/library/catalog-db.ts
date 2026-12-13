import "server-only";

import { catalogFailure, toCatalogEntries, type CatalogPage, type CatalogRow } from "./catalog-failure";
import {
  CATALOG_PAGE_SIZE,
  catalogLimit,
  type CatalogKind,
  type CatalogOrder,
} from "./catalog-ref";
import type { Db, LibraryResult } from "./db";

/**
 * The member's own saved albums and followed artists, read and written with
 * THEIR login, so the database's Row Level Security decides as well (migration 5,
 * supabase/migrations/20261213230000_saved_albums_followed_artists.sql). Every
 * query also names the member explicitly, so a mistake in a policy could not
 * widen it.
 *
 * Only ids are stored. Nothing here knows a name, cover or release date.
 */
const TABLE = {
  album: { table: "user_saved_albums", column: "provider_album_id" },
  artist: { table: "user_followed_artists", column: "provider_artist_id" },
} as const;

const PROVIDER = "spotify";

export async function listCatalog(
  db: Db,
  userId: string,
  kind: CatalogKind,
  options: { order: CatalogOrder; offset: number },
): Promise<LibraryResult<CatalogPage>> {
  const { table, column } = TABLE[kind];
  const offset = Math.max(0, Math.min(options.offset, catalogLimit(kind)));
  const ascending = options.order === "oldest";
  const { data, error, count } = await db
    .from(table)
    .select(`provider, ${column}, created_at`, { count: "exact" })
    .eq("user_id", userId)
    .order("created_at", { ascending })
    .order("id", { ascending })
    .range(offset, offset + CATALOG_PAGE_SIZE - 1);
  if (error) return { ok: false, failure: catalogFailure(error, kind) };

  const total = count ?? 0;
  const next = offset + CATALOG_PAGE_SIZE;
  return {
    ok: true,
    data: { entries: toCatalogEntries(data as unknown as CatalogRow[], kind), nextOffset: next < total ? next : null, total },
  };
}

/** Which of these ids the member has saved / follows. Returns the ids. */
export async function catalogAmong(db: Db, userId: string, kind: CatalogKind, ids: readonly string[]): Promise<LibraryResult<Set<string>>> {
  if (ids.length === 0) return { ok: true, data: new Set() };
  const { table, column } = TABLE[kind];
  const { data, error } = await db
    .from(table)
    .select(`provider, ${column}`)
    .eq("user_id", userId)
    .eq("provider", PROVIDER)
    .in(column, [...ids]);
  if (error) return { ok: false, failure: catalogFailure(error, kind) };
  return { ok: true, data: new Set(toCatalogEntries(data as unknown as CatalogRow[], kind).map((entry) => entry.providerId)) };
}

/** Saves/follows or removes. Both are safe to repeat: doing it twice is still one row. */
export async function setCatalogMark(db: Db, userId: string, kind: CatalogKind, id: string, on: boolean): Promise<LibraryResult<void>> {
  const { table, column } = TABLE[kind];
  if (on) {
    const { error } = await db.from(table).insert({ user_id: userId, provider: PROVIDER, [column]: id });
    // 23505: already there. That is the state that was asked for.
    if (error && error.code !== "23505") {
      return {
        ok: false,
        failure: catalogFailure(error, kind, kind === "album" ? "SONORA could not save that album. Try again." : "SONORA could not follow that artist. Try again."),
      };
    }
    return { ok: true, data: undefined };
  }
  const { error } = await db.from(table).delete().eq("user_id", userId).eq("provider", PROVIDER).eq(column, id);
  if (error) {
    return {
      ok: false,
      failure: catalogFailure(error, kind, kind === "album" ? "SONORA could not remove that album. Try again." : "SONORA could not unfollow that artist. Try again."),
    };
  }
  return { ok: true, data: undefined };
}
