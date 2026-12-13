/**
 * Saved albums and followed artists: the ONLY thing SONORA stores about them is
 * the provider's own id (Spotify's terms forbid keeping copies of its content).
 * Names, covers, release dates and track lists are read live when shown.
 *
 * Pure functions, safe in the browser and on the server. Every id is checked
 * against the exact shape Spotify uses before it is used in a request, an
 * address or a query. Only Spotify has albums and artists today: YouTube has
 * none, and SONORA Music has no catalogue yet.
 */
import { z } from "zod";

export const CATALOG_KINDS = ["album", "artist"] as const;
export type CatalogKind = (typeof CATALOG_KINDS)[number];

export const CATALOG_PROVIDER = "spotify" as const;

/** A Spotify id: 22 letters and digits. */
export const SPOTIFY_CATALOG_ID = /^[A-Za-z0-9]{22}$/;

/** Matches the database limits in migration 5. */
export const MAX_SAVED_ALBUMS = 2000;
export const MAX_FOLLOWED_ARTISTS = 2000;

/** One Library page of saved albums or followed artists (and of ids per request). */
export const CATALOG_PAGE_SIZE = 20;
/** How many ids a "which of these are saved" question may carry. */
export const MAX_CATALOG_IDS_PER_REQUEST = 50;

export const CATALOG_LABEL: Readonly<Record<CatalogKind, { one: string; many: string }>> = {
  album: { one: "album", many: "albums" },
  artist: { one: "artist", many: "artists" },
};

export function isCatalogKind(value: unknown): value is CatalogKind {
  return typeof value === "string" && (CATALOG_KINDS as readonly string[]).includes(value);
}

export function isValidCatalogId(value: unknown): value is string {
  return typeof value === "string" && SPOTIFY_CATALOG_ID.test(value);
}

export function catalogLimit(kind: CatalogKind): number {
  return kind === "album" ? MAX_SAVED_ALBUMS : MAX_FOLLOWED_ARTISTS;
}

/** "album:4uLU6hMCjMI75M1A2tKUQC": one string per item, for maps. */
export function catalogKey(kind: CatalogKind, id: string): string {
  return `${kind}:${id}`;
}

/**
 * "ID,ID,..." from an address. Returns null when anything is malformed or there
 * are too many, and drops repeats while keeping the order.
 */
export function parseCatalogIds(raw: string, max: number = MAX_CATALOG_IDS_PER_REQUEST): string[] | null {
  if (raw.trim() === "") return [];
  const parts = raw.split(",");
  if (parts.length > max * 2) return null;
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const part of parts) {
    const id = part.trim();
    if (!isValidCatalogId(id)) return null;
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids.length > max ? null : ids;
}

/** Where the item lives on Spotify (always https, always built from a checked id). */
export function spotifyCatalogUrl(kind: CatalogKind, id: string): string {
  return `https://open.spotify.com/${kind}/${id}`;
}

/** For Server Actions: the input is checked again on the server, with a message. */
export const setAlbumSavedSchema = z
  .object({ albumId: z.string(), saved: z.boolean() })
  .strict()
  .refine((value) => isValidCatalogId(value.albumId), { message: "That is not a valid album." });

export const setArtistFollowedSchema = z
  .object({ artistId: z.string(), followed: z.boolean() })
  .strict()
  .refine((value) => isValidCatalogId(value.artistId), { message: "That is not a valid artist." });

/** The two orders of a saved list. */
export const CATALOG_ORDERS = ["newest", "oldest"] as const;
export type CatalogOrder = (typeof CATALOG_ORDERS)[number];
