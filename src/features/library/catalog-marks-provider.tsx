"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { MAX_CATALOG_IDS_PER_REQUEST, catalogKey, type CatalogKind } from "@/lib/library/catalog-ref";

import { setAlbumSavedAction, setArtistFollowedAction } from "./catalog-actions";

/** Buttons that ask in the same moment are sent as one request. */
const BATCH_DELAY_MS = 40;

interface MarksValue {
  /** true / false once known; undefined while the answer is still on its way. */
  isMarked: (kind: CatalogKind, id: string) => boolean | undefined;
  isPending: (kind: CatalogKind, id: string) => boolean;
  /** Ask whether these are saved / followed. Several calls close together become one request. */
  ensure: (kind: CatalogKind, ids: readonly string[]) => void;
  /** Record what a list already told us (e.g. everything on the Albums tab is saved). */
  seed: (kind: CatalogKind, ids: readonly string[], marked: boolean) => void;
  /** Save/follow or remove; shows the change at once and puts it back if saving fails. */
  toggle: (kind: CatalogKind, id: string, name: string) => void;
  /** Set when saving is impossible for a reason the member should know (e.g. migration not run). */
  problem: string | null;
}

const MarksContext = createContext<MarksValue | null>(null);

interface StatusBody {
  ok: boolean;
  data?: { marked: string[] };
  error?: { code: string; message: string };
}

const ROUTE: Record<CatalogKind, string> = { album: "albums", artist: "artists" };

/**
 * One shared record of which albums the signed-in member has saved and which
 * artists they follow, so the button on a search result, the album page and the
 * Library always agree. It lives inside the signed-in area, so it is thrown
 * away on sign-out and never leaks to the next person using this browser. Only
 * ids are involved.
 */
export function CatalogMarksProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const [known, setKnown] = useState<Readonly<Record<string, boolean>>>({});
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const knownRef = useRef(known);
  const pendingRef = useRef(pending);
  const asked = useRef(new Set<string>());
  const queue = useRef(new Map<CatalogKind, Set<string>>());
  const timer = useRef<number | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    knownRef.current = known;
    pendingRef.current = pending;
  }, [known, pending]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  const flush = useCallback(async () => {
    timer.current = null;
    const batches = [...queue.current.entries()];
    queue.current.clear();
    for (const [kind, idSet] of batches) {
      const ids = [...idSet];
      for (let start = 0; start < ids.length; start += MAX_CATALOG_IDS_PER_REQUEST) {
        const chunk = ids.slice(start, start + MAX_CATALOG_IDS_PER_REQUEST);
        try {
          const response = await fetch(`/api/v1/library/${ROUTE[kind]}/status?items=${encodeURIComponent(chunk.join(","))}`, { cache: "no-store" });
          const body = (await response.json()) as StatusBody;
          if (!mounted.current) return;
          if (body.ok && body.data) {
            const marked = new Set(body.data.marked);
            setKnown((current) => {
              const next = { ...current };
              // An answer must not undo a change the member made while it was on its way.
              for (const id of chunk) if (!pendingRef.current.has(catalogKey(kind, id))) next[catalogKey(kind, id)] = marked.has(id);
              return next;
            });
          } else if (body.error?.code === "unavailable") {
            setProblem(body.error.message);
          } else {
            // Not a lasting problem (signed out, slow down...): allow asking again later.
            for (const id of chunk) asked.current.delete(catalogKey(kind, id));
          }
        } catch {
          for (const id of chunk) asked.current.delete(catalogKey(kind, id));
        }
      }
    }
  }, []);

  const ensure = useCallback(
    (kind: CatalogKind, ids: readonly string[]) => {
      let added = false;
      for (const id of ids) {
        const key = catalogKey(kind, id);
        if (key in knownRef.current || asked.current.has(key)) continue;
        asked.current.add(key);
        const set = queue.current.get(kind) ?? new Set<string>();
        set.add(id);
        queue.current.set(kind, set);
        added = true;
      }
      if (added && timer.current === null) timer.current = window.setTimeout(() => void flush(), BATCH_DELAY_MS);
    },
    [flush],
  );

  const seed = useCallback((kind: CatalogKind, ids: readonly string[], marked: boolean) => {
    setKnown((current) => {
      const next = { ...current };
      for (const id of ids) {
        const key = catalogKey(kind, id);
        if (!pendingRef.current.has(key)) next[key] = marked;
      }
      return next;
    });
  }, []);

  const toggle = useCallback(
    (kind: CatalogKind, id: string, name: string) => {
      const key = catalogKey(kind, id);
      if (pendingRef.current.has(key)) return;
      const before = knownRef.current[key] === true;
      const after = !before;

      // Show the change now; put it back if the server says no.
      pendingRef.current = new Set(pendingRef.current).add(key);
      setPending(pendingRef.current);
      setKnown((current) => ({ ...current, [key]: after }));

      const request = kind === "album" ? setAlbumSavedAction({ albumId: id, saved: after }) : setArtistFollowedAction({ artistId: id, followed: after });
      void request.then((result) => {
        if (!mounted.current) return;
        const nextPending = new Set(pendingRef.current);
        nextPending.delete(key);
        pendingRef.current = nextPending;
        setPending(nextPending);
        if (result.ok) {
          setAnnouncement(
            kind === "album"
              ? after
                ? `${name} saved to your albums.`
                : `${name} removed from your albums.`
              : after
                ? `You now follow ${name}.`
                : `You no longer follow ${name}.`,
          );
          return;
        }
        setKnown((current) => ({ ...current, [key]: before }));
        if (result.error.code === "unavailable") setProblem(result.error.message);
        toast({
          title:
            kind === "album"
              ? after
                ? "Could not save that album"
                : "Could not remove that album"
              : after
                ? "Could not follow that artist"
                : "Could not unfollow that artist",
          description: result.error.message,
          tone: "warning",
        });
      });
    },
    [toast],
  );

  const value = useMemo<MarksValue>(
    () => ({
      isMarked: (kind, id) => known[catalogKey(kind, id)],
      isPending: (kind, id) => pending.has(catalogKey(kind, id)),
      ensure,
      seed,
      toggle,
      problem,
    }),
    [known, pending, ensure, seed, toggle, problem],
  );

  return (
    <MarksContext.Provider value={value}>
      {children}
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </MarksContext.Provider>
  );
}

export function useCatalogMarks(): MarksValue {
  const value = useContext(MarksContext);
  if (!value) throw new Error("useCatalogMarks must be used inside <CatalogMarksProvider>.");
  return value;
}
