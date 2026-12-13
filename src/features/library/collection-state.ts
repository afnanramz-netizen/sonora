/**
 * State of one Library list (liked songs, or recently played): a page of saved
 * ids from SONORA's database, then their LIVE details from the providers.
 * Pure, so it can be tested without a browser.
 *
 * Answers belong to one list (provider filter + sort order). An answer for a
 * list the member has already left is ignored, so switching quickly can never
 * show songs under the wrong filter.
 */
import { trackKey, type LikedOrder, type LibraryProvider } from "@/lib/library/track-ref";
import type { ResolvedTrack } from "@/lib/music/library/types";

export type CollectionKind = "liked" | "recent" | "playlist";

export interface CollectionEntry {
  readonly provider: LibraryProvider;
  readonly providerId: string;
  /** When it was liked / last played / added to the playlist. ISO 8601. */
  readonly at: string;
  /** Playlists only: the id of this place in the playlist, used to move and remove it. */
  readonly trackId?: string;
}

export interface CollectionState {
  readonly key: string;
  readonly phase: "loading" | "ready" | "failed";
  readonly entries: readonly CollectionEntry[];
  readonly resolved: Readonly<Record<string, ResolvedTrack>>;
  readonly nextCursor: string | null;
  readonly total: number;
  readonly loadingMore: boolean;
  /** True from the moment ids arrive until their details have been asked for. */
  readonly resolving: boolean;
  /**
   * The time the latest page arrived, for "Liked 3 days ago". It is read when the data
   * arrives, never while rendering: Next.js cannot prerender a page that reads the clock.
   */
  readonly loadedAtMs: number;
  readonly failure: string | null;
  /** The database update (migration 3) has not been run. */
  readonly storageMissing: boolean;
}

export type CollectionAction =
  | { type: "loading"; key: string }
  | { type: "moreLoading"; key: string }
  | {
      type: "loaded";
      key: string;
      entries: readonly CollectionEntry[];
      nextCursor: string | null;
      total: number;
      append: boolean;
      nowMs: number;
    }
  | { type: "resolving"; key: string }
  /** A song the member took out of a playlist: it leaves the list at once. */
  | { type: "removed"; key: string; trackKey: string }
  /** A song the member dragged to the place another song holds. */
  | { type: "moved"; key: string; trackKey: string; targetKey: string }
  /** Puts back what was on screen before a change that the server refused. */
  | { type: "entriesReplaced"; key: string; entries: readonly CollectionEntry[]; total: number; nextCursor: string | null }
  | { type: "resolved"; key: string; results: readonly ResolvedTrack[] }
  | { type: "failed"; key: string; message: string; append: boolean; storageMissing?: boolean };

export function collectionKey(kind: CollectionKind, provider: LibraryProvider | null, order: LikedOrder, playlistId?: string): string {
  if (kind === "playlist") return `playlist|${playlistId ?? ""}`;
  return `${kind}|${provider ?? "all"}|${kind === "liked" ? order : "recent"}`;
}

/**
 * Moves one entry to the place another entry holds: moving down puts it just after
 * the target, moving up puts it just before. The same rule as the database's
 * move_playlist_track(). Returns the same list when either entry is not there.
 */
export function moveEntry(entries: readonly CollectionEntry[], trackKeyToMove: string, targetKey: string): CollectionEntry[] {
  const from = entries.findIndex((entry) => trackKey(entry) === trackKeyToMove);
  const to = entries.findIndex((entry) => trackKey(entry) === targetKey);
  if (from < 0 || to < 0 || from === to) return [...entries];
  const next = [...entries];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved!);
  return next;
}

/**
 * The cursor (an offset into the list) after `removed` songs above it have been
 * taken out of the saved list: the rest of the list moved up by that many places,
 * so the next page starts that much earlier. Otherwise a song would be skipped.
 */
export function adjustCursor(cursor: string | null, removed: number): string | null {
  if (cursor === null) return null;
  const offset = Number(cursor);
  if (!Number.isInteger(offset) || offset < 0) return cursor;
  return String(Math.max(0, offset - Math.max(0, removed)));
}

export function createCollectionState(key: string): CollectionState {
  return {
    key,
    phase: "loading",
    entries: [],
    resolved: {},
    nextCursor: null,
    total: 0,
    loadingMore: false,
    resolving: false,
    loadedAtMs: 0,
    failure: null,
    storageMissing: false,
  };
}

/** Adds entries after the existing ones, skipping any already listed (a list can shift between pages). */
export function appendEntries(current: readonly CollectionEntry[], more: readonly CollectionEntry[]): CollectionEntry[] {
  const seen = new Set(current.map(trackKey));
  const merged = [...current];
  for (const entry of more) {
    const key = trackKey(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(entry);
  }
  return merged;
}

export function collectionReducer(state: CollectionState, action: CollectionAction): CollectionState {
  if (action.type === "loading") return createCollectionState(action.key);
  if (action.key !== state.key) return state;

  switch (action.type) {
    case "moreLoading":
      return { ...state, loadingMore: true, failure: null };
    case "loaded":
      return {
        ...state,
        phase: "ready",
        entries: action.append ? appendEntries(state.entries, action.entries) : [...action.entries],
        nextCursor: action.nextCursor,
        total: action.total,
        loadingMore: false,
        resolving: action.entries.length > 0,
        loadedAtMs: action.nowMs,
        failure: null,
        storageMissing: false,
      };
    case "resolving":
      return { ...state, resolving: true };
    case "resolved": {
      const resolved = { ...state.resolved };
      for (const result of action.results) resolved[trackKey(result)] = result;
      return { ...state, resolved, resolving: false };
    }
    case "removed": {
      if (!state.entries.some((entry) => trackKey(entry) === action.trackKey)) return state;
      return {
        ...state,
        entries: state.entries.filter((entry) => trackKey(entry) !== action.trackKey),
        total: Math.max(0, state.total - 1),
        nextCursor: adjustCursor(state.nextCursor, 1),
      };
    }
    case "moved":
      return { ...state, entries: moveEntry(state.entries, action.trackKey, action.targetKey) };
    case "entriesReplaced":
      return { ...state, entries: [...action.entries], total: action.total, nextCursor: action.nextCursor };
    case "failed":
      // A failed "load more" keeps the songs already on screen.
      if (action.append) return { ...state, loadingMore: false, failure: action.message };
      return {
        ...state,
        phase: "failed",
        loadingMore: false,
        resolving: false,
        failure: action.message,
        storageMissing: action.storageMissing === true,
      };
  }
}

/** Entries whose live details could not be read yet or at all, for the page's summary notice. */
export function unresolvedStatuses(state: CollectionState): ReadonlySet<ResolvedTrack["status"]> {
  const statuses = new Set<ResolvedTrack["status"]>();
  for (const entry of state.entries) {
    const result = state.resolved[trackKey(entry)];
    if (result && result.status !== "ok") statuses.add(result.status);
  }
  return statuses;
}

/** Whether a song matches the member's own filter text (title, artists, album). */
export function matchesTrackText(result: ResolvedTrack | undefined, query: string): boolean {
  const text = query.trim().toLowerCase();
  if (text === "") return true;
  const track = result?.track;
  if (!track || track.kind !== "track") return false;
  return [track.title, ...track.artists, track.album ?? ""].some((part) => part.toLowerCase().includes(text));
}

/** "today", "yesterday", "3 days ago", or the date: shown under a saved song. */
export function describeAdded(iso: string, nowMs: number, verb: "Liked" | "Played" | "Added" | "Saved" | "Followed"): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return "";
  const days = Math.floor((nowMs - then) / 86_400_000);
  if (days <= 0) return `${verb} today`;
  if (days === 1) return `${verb} yesterday`;
  if (days < 30) return `${verb} ${days} days ago`;
  return `${verb} ${new Date(then).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`;
}
