import { isMusicSourceId } from "@/lib/music/sources/capabilities";

import { ROOM_CATEGORIES, type RoomCategory } from "@/types/content";

import { DISCOVER_SORTS, ROOM_TAG_MAX_LENGTH, isValidRoomTag, normalizeRoomTag, type DiscoverSort } from "./settings";

export const DISCOVER_QUERY_MAX = 60;
export const DISCOVER_PAGE_MAX = 500;

export interface DiscoverParams {
  readonly query: string | null;
  readonly source: string | null;
  readonly category: RoomCategory | null;
  readonly tag: string | null;
  readonly sort: DiscoverSort;
  readonly page: number;
}

/**
 * Reads the discovery search from a page address or a request. Anything odd falls
 * back to the plain default (never an error), and nothing odd reaches the
 * database: the source must be a known one, the category one of the five, the tag
 * a well-formed tag, the sort one of four, the page a whole number between 1 and
 * 500, the words short and without control characters.
 */
export function parseDiscoverParams(params: { get(name: string): string | null }): DiscoverParams {
  const rawQuery = (params.get("q") ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, DISCOVER_QUERY_MAX).trim();
  const rawSource = params.get("source");
  const rawCategory = params.get("category");
  const rawTag = normalizeRoomTag((params.get("tag") ?? "").slice(0, ROOM_TAG_MAX_LENGTH * 2));
  const rawSort = params.get("sort");
  const rawPage = Number(params.get("page") ?? "1");

  return {
    query: rawQuery.length > 0 ? rawQuery : null,
    source: rawSource && isMusicSourceId(rawSource) ? rawSource : null,
    category: rawCategory && (ROOM_CATEGORIES as readonly string[]).includes(rawCategory) ? (rawCategory as RoomCategory) : null,
    tag: isValidRoomTag(rawTag) ? rawTag : null,
    sort: (DISCOVER_SORTS as readonly string[]).includes(rawSort ?? "") ? (rawSort as DiscoverSort) : "newest",
    page: Number.isInteger(rawPage) && rawPage >= 1 ? Math.min(rawPage, DISCOVER_PAGE_MAX) : 1,
  };
}

/** The address query for a search: only what differs from the default is written. */
export function discoverSearch(params: Partial<DiscoverParams>): string {
  const search = new URLSearchParams();
  if (params.query) search.set("q", params.query);
  if (params.source) search.set("source", params.source);
  if (params.category) search.set("category", params.category);
  if (params.tag) search.set("tag", params.tag);
  if (params.sort && params.sort !== "newest") search.set("sort", params.sort);
  if (params.page && params.page > 1) search.set("page", String(params.page));
  const text = search.toString();
  return text ? `?${text}` : "";
}
