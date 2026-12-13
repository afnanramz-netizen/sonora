/**
 * The pure parts of the saved-albums / followed-artists database layer: the
 * plain-language wording for a database refusal, and cleaning of stored rows. No
 * database and no server-only code, so both can be tested directly.
 */
import type { ActionFailure } from "@/types/result";
import { fail } from "@/lib/utils/result";

import { catalogLimit, isValidCatalogId, CATALOG_LABEL, type CatalogKind } from "./catalog-ref";
import { libraryFailure, type DbError } from "./failure";

export interface CatalogEntry {
  /** The provider's id (Spotify). */
  readonly providerId: string;
  /** When it was saved or followed. ISO 8601. */
  readonly at: string;
}

export interface CatalogPage {
  readonly entries: readonly CatalogEntry[];
  /** Offset of the next page, or null when this was the last. */
  readonly nextOffset: number | null;
  /** Total in the whole list. */
  readonly total: number;
}

/** The sentence for "the database update has not been run", shared by routes and actions. */
export const CATALOG_STORAGE_MISSING_MESSAGE =
  "Saved albums and followed artists are not set up on this server yet: the database update (migration 5) has not been run.";

/** Turns a database refusal into the plain-language failure the interface shows. */
export function catalogFailure(error: DbError, kind: CatalogKind, fallback?: string): ActionFailure {
  const code = error.code ?? "";
  const text = error.message ?? "";
  // 42P01: table does not exist. PGRST205/PGRST202: not in PostgREST's schema cache.
  if (code === "42P01" || code === "PGRST205" || code === "PGRST202" || text.includes("schema cache")) {
    return fail("unavailable", CATALOG_STORAGE_MISSING_MESSAGE);
  }
  if (text.includes("too_many_saved_albums") || text.includes("too_many_followed_artists")) {
    const limit = catalogLimit(kind).toLocaleString("en-US");
    return fail(
      "conflict",
      kind === "album"
        ? `You have reached the limit of ${limit} saved albums. Remove some to save more.`
        : `You have reached the limit of ${limit} followed artists. Unfollow some to follow more.`,
    );
  }
  return libraryFailure(error, fallback ?? `SONORA could not reach your ${CATALOG_LABEL[kind].many}. Try again.`);
}

export interface CatalogRow {
  readonly provider: string;
  readonly provider_album_id?: string;
  readonly provider_artist_id?: string;
  readonly created_at?: string;
}

/** A row that does not look right is skipped, never passed on. */
export function toCatalogEntries(rows: readonly CatalogRow[], kind: CatalogKind): CatalogEntry[] {
  const entries: CatalogEntry[] = [];
  for (const row of rows) {
    const id = kind === "album" ? row.provider_album_id : row.provider_artist_id;
    if (row.provider === "spotify" && isValidCatalogId(id)) entries.push({ providerId: id, at: row.created_at ?? "" });
  }
  return entries;
}
