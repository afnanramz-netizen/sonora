/**
 * Recent searches, kept only in this browser (localStorage), never sent to
 * SONORA's servers or database. Pure helpers plus a tiny store that React can
 * subscribe to.
 */
export const MAX_RECENT = 8;
const STORAGE_KEY = "sonora:recent-searches:v1";

/** Newest first, no duplicates (ignoring case), at most MAX_RECENT. */
export function addRecent(list: readonly string[], query: string): string[] {
  const text = query.trim();
  if (text.length < 2) return [...list];
  const lower = text.toLowerCase();
  return [text, ...list.filter((entry) => entry.toLowerCase() !== lower)].slice(0, MAX_RECENT);
}

export function removeRecent(list: readonly string[], query: string): string[] {
  const lower = query.toLowerCase();
  return list.filter((entry) => entry.toLowerCase() !== lower);
}

/** Recent searches that start with what is being typed (all of them when it is empty). */
export function matchRecent(list: readonly string[], typed: string): string[] {
  const lower = typed.trim().toLowerCase();
  if (lower === "") return [...list];
  return list.filter((entry) => entry.toLowerCase().startsWith(lower) && entry.toLowerCase() !== lower);
}

/** Reads whatever is stored, trusting none of it. */
export function parseStored(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value
      .filter((entry): entry is string => typeof entry === "string" && entry.trim().length >= 2 && entry.length <= 100)
      .slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

/* ---- A store React can subscribe to (useSyncExternalStore) ---------------- */

const EMPTY: readonly string[] = Object.freeze([]);
let snapshot: readonly string[] = EMPTY;
let loaded = false;
const listeners = new Set<() => void>();

function load(): void {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    snapshot = parseStored(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    snapshot = EMPTY;
  }
}

function commit(next: readonly string[]): void {
  snapshot = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the list still works until the page closes.
  }
  listeners.forEach((listener) => listener());
}

export const recentSearchesStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot(): readonly string[] {
    load();
    return snapshot;
  },
  getServerSnapshot(): readonly string[] {
    return EMPTY;
  },
  add(query: string) {
    load();
    commit(addRecent(snapshot, query));
  },
  remove(query: string) {
    load();
    commit(removeRecent(snapshot, query));
  },
  clear() {
    load();
    commit([]);
  },
};
