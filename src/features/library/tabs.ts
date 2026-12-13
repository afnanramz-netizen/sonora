/**
 * The tabs of the Library page. In a plain module (not a "use client" file) so both the
 * server page, which reads `?tab=`, and the browser screen can use the same list.
 */
export type LibraryTab = "liked" | "recent" | "playlists" | "albums" | "artists";

export const LIBRARY_TABS: readonly LibraryTab[] = ["liked", "recent", "playlists", "albums", "artists"];

/** The tab named in an address, or the first one when it is missing or not a real tab. */
export function parseLibraryTab(value: string | undefined): LibraryTab {
  return (LIBRARY_TABS as readonly string[]).includes(value ?? "") ? (value as LibraryTab) : "liked";
}
