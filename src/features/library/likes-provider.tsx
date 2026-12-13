"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { MAX_REFS_PER_REQUEST, trackKey, type TrackRef } from "@/lib/library/track-ref";

import { setLikedAction } from "./actions";

/** Heart buttons that ask in the same moment are sent as one request. */
const BATCH_DELAY_MS = 40;

interface LikesValue {
  /** true / false once known; undefined while the answer is still on its way. */
  isLiked: (ref: TrackRef) => boolean | undefined;
  isPending: (ref: TrackRef) => boolean;
  /** Ask whether these are liked. Several calls close together become one request. */
  ensure: (refs: readonly TrackRef[]) => void;
  /** Record what a list already told us (e.g. everything on the Liked Songs page is liked). */
  seed: (refs: readonly TrackRef[], liked: boolean) => void;
  /** Like or unlike; shows the change at once and puts it back if saving fails. */
  toggle: (ref: TrackRef, title: string) => void;
  /** Set when saving is impossible for a reason the member should know (e.g. migration not run). */
  problem: string | null;
}

const LikesContext = createContext<LikesValue | null>(null);

interface StatusBody {
  ok: boolean;
  data?: { liked: string[] };
  error?: { code: string; message: string };
}

/**
 * One shared record of which songs the signed-in member likes, so a heart in the
 * search results and the same song in the Library always agree. It lives inside
 * the signed-in area, so it is thrown away on sign-out and never leaks to the
 * next person using this browser. Only ids are involved.
 */
export function LikesProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const [known, setKnown] = useState<Readonly<Record<string, boolean>>>({});
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const knownRef = useRef(known);
  const pendingRef = useRef(pending);
  const asked = useRef(new Set<string>());
  const queue = useRef(new Map<string, TrackRef>());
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
    const batch = [...queue.current.values()];
    queue.current.clear();
    for (let start = 0; start < batch.length; start += MAX_REFS_PER_REQUEST) {
      const chunk = batch.slice(start, start + MAX_REFS_PER_REQUEST);
      const keys = chunk.map(trackKey);
      try {
        const response = await fetch(`/api/v1/library/liked/status?items=${encodeURIComponent(keys.join(","))}`, { cache: "no-store" });
        const body = (await response.json()) as StatusBody;
        if (!mounted.current) return;
        if (body.ok && body.data) {
          const liked = new Set(body.data.liked);
          setKnown((current) => {
            const next = { ...current };
            // An answer must not undo a change the member made while it was on its way.
            for (const key of keys) if (!pendingRef.current.has(key)) next[key] = liked.has(key);
            return next;
          });
        } else if (body.error?.code === "unavailable") {
          setProblem(body.error.message);
        } else {
          // Not a lasting problem (signed out, slow down...): allow asking again later.
          for (const key of keys) asked.current.delete(key);
        }
      } catch {
        for (const key of keys) asked.current.delete(key);
      }
    }
  }, []);

  const ensure = useCallback(
    (refs: readonly TrackRef[]) => {
      let added = false;
      for (const ref of refs) {
        const key = trackKey(ref);
        if (key in knownRef.current || asked.current.has(key)) continue;
        asked.current.add(key);
        queue.current.set(key, ref);
        added = true;
      }
      if (added && timer.current === null) timer.current = window.setTimeout(() => void flush(), BATCH_DELAY_MS);
    },
    [flush],
  );

  const seed = useCallback((refs: readonly TrackRef[], liked: boolean) => {
    setKnown((current) => {
      const next = { ...current };
      for (const ref of refs) {
        const key = trackKey(ref);
        if (!pendingRef.current.has(key)) next[key] = liked;
      }
      return next;
    });
  }, []);

  const toggle = useCallback(
    (ref: TrackRef, title: string) => {
      const key = trackKey(ref);
      if (pendingRef.current.has(key)) return;
      const before = knownRef.current[key] === true;
      const after = !before;

      // Show the change now; put it back if the server says no.
      pendingRef.current = new Set(pendingRef.current).add(key);
      setPending(pendingRef.current);
      setKnown((current) => ({ ...current, [key]: after }));

      void setLikedAction({ provider: ref.provider, providerId: ref.providerId, liked: after }).then((result) => {
        if (!mounted.current) return;
        const nextPending = new Set(pendingRef.current);
        nextPending.delete(key);
        pendingRef.current = nextPending;
        setPending(nextPending);
        if (result.ok) {
          setAnnouncement(after ? `${title} added to Liked Songs.` : `${title} removed from Liked Songs.`);
          return;
        }
        setKnown((current) => ({ ...current, [key]: before }));
        if (result.error.code === "unavailable") setProblem(result.error.message);
        toast({
          title: after ? "Could not like that song" : "Could not remove that song",
          description: result.error.message,
          tone: "warning",
        });
      });
    },
    [toast],
  );

  const value = useMemo<LikesValue>(
    () => ({
      isLiked: (ref) => known[trackKey(ref)],
      isPending: (ref) => pending.has(trackKey(ref)),
      ensure,
      seed,
      toggle,
      problem,
    }),
    [known, pending, ensure, seed, toggle, problem],
  );

  return (
    <LikesContext.Provider value={value}>
      {children}
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </LikesContext.Provider>
  );
}

export function useLikes(): LikesValue {
  const value = useContext(LikesContext);
  if (!value) throw new Error("useLikes must be used inside <LikesProvider>.");
  return value;
}
