/**
 * GIFs come from GIPHY. A message holds only a GIPHY id (letters and digits), the size and a short
 * title; the app builds the picture address from the id itself, so a message can never point at
 * another web site. Searching goes through SONORA's server (GIPHY_API_KEY never reaches a browser).
 */
import { shorten } from "./thread-state";

/** The one kind of id a GIF message may carry (the database checks the same pattern). */
export const GIF_ID_PATTERN = /^[A-Za-z0-9]{5,40}$/;
export const GIF_QUERY_MAX = 50;
export const GIF_PAGE_SIZE = 24;
export const GIF_DIMENSION_MAX = 2000;

export interface GifRef {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly title: string | null;
}

export const isGifId = (value: unknown): value is string => typeof value === "string" && GIF_ID_PATTERN.test(value);

/** A small copy of the GIF (about 200 pixels wide): what chat and the picker show. */
export function gifImageUrl(id: string): string {
  if (!isGifId(id)) throw new Error("not a GIF id");
  return `https://media.giphy.com/media/${id}/200w.gif`;
}

/** The GIF's page on GIPHY (the "Powered by GIPHY" link). */
export function gifPageUrl(id: string): string {
  if (!isGifId(id)) throw new Error("not a GIF id");
  return `https://giphy.com/gifs/${id}`;
}

/** What a person typed to search for, tidied: one line, trimmed, at most 50 characters. */
export function cleanGifQuery(value: string | null | undefined): string {
  return (value ?? "").replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0, GIF_QUERY_MAX);
}

export interface GifPage {
  readonly items: readonly GifRef[];
  /** Where the next page starts, or null at the end. */
  readonly next: number | null;
}

const int = (value: unknown): number | null => {
  const n = typeof value === "string" ? Number(value) : typeof value === "number" ? value : Number.NaN;
  return Number.isFinite(n) && n >= 1 && n <= GIF_DIMENSION_MAX ? Math.round(n) : null;
};

/**
 * Turns GIPHY's answer into the few facts SONORA keeps. Anything unexpected is dropped, never
 * passed on: only a plain id, a size and a short title survive.
 */
export function parseGiphyPage(body: unknown, offset: number): GifPage {
  const record = (typeof body === "object" && body !== null ? body : {}) as { data?: unknown; pagination?: { total_count?: unknown; count?: unknown } };
  const seen = new Set<string>();
  const items: GifRef[] = [];
  if (Array.isArray(record.data)) {
    for (const entry of record.data) {
      if (typeof entry !== "object" || entry === null) continue;
      const item = entry as { id?: unknown; title?: unknown; images?: { fixed_width?: { width?: unknown; height?: unknown } } };
      if (!isGifId(item.id) || seen.has(item.id)) continue;
      const width = int(item.images?.fixed_width?.width);
      const height = int(item.images?.fixed_width?.height);
      if (width === null || height === null) continue;
      seen.add(item.id);
      const title = typeof item.title === "string" ? shorten(item.title, 100) : "";
      items.push({ id: item.id, width, height, title: title === "" ? null : title });
    }
  }
  const total = typeof record.pagination?.total_count === "number" ? record.pagination.total_count : 0;
  const count = typeof record.pagination?.count === "number" ? record.pagination.count : items.length;
  const next = count > 0 && offset + count < total ? offset + count : null;
  return { items, next };
}

/** What a browser keeps of the route's answer: only well-formed GIFs, whatever came back. */
export function parseGifRefs(value: unknown): GifRef[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (typeof entry !== "object" || entry === null) return [];
    const item = entry as { id?: unknown; width?: unknown; height?: unknown; title?: unknown };
    if (!isGifId(item.id)) return [];
    const width = int(item.width);
    const height = int(item.height);
    if (width === null || height === null) return [];
    return [{ id: item.id, width, height, title: typeof item.title === "string" && item.title !== "" ? item.title.slice(0, 100) : null }];
  });
}
