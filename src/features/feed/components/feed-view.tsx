"use client";

import { Loader2, Newspaper, RefreshCw } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterChips } from "@/components/ui/filter-chips";
import { Skeleton } from "@/components/ui/skeleton";
import { useUserLive } from "@/features/live-rooms/hooks/use-user-live";
import { EMPTY_TEXT, FILTER_LABEL, appendPage, filterFromLabel, guessReaction, hasNewer, withReactions } from "@/lib/feed/present";
import { FEED_FILTERS, type FeedCursor, type FeedFilter, type FeedItem, type FeedPage, type ListeningNowEntry } from "@/lib/feed/types";

import { hideActivityAction, loadFeedPageAction, toggleReactionAction } from "../actions";
import { ActivityCard, Sentence } from "./activity-card";
import { ListeningNow } from "./listening-now";
import { attempt } from "@/lib/actions/attempt";

const FILTER_LABELS = FEED_FILTERS.map((filter) => FILTER_LABEL[filter]);

/**
 * The feed: filters, the items, endless paging, a "new activity" notice when something
 * arrives while you look, reactions and removing your own items. Everything shown
 * comes from the database already filtered by privacy and blocks; nothing here
 * decides who may see what. A newer request always wins over an older one, so a
 * slow answer can never replace a fresh one.
 */
export function FeedView({ viewerId, initial, listening }: { viewerId: string; initial: FeedPage; listening: ListeningNowEntry[] }) {
  const toast = useToast();
  const reduceMotion = useReducedMotion();
  const [filter, setFilter] = useState<FeedFilter>("all");
  const [items, setItems] = useState<FeedItem[]>(initial.items);
  const [next, setNext] = useState<FeedCursor | null>(initial.next);
  const [phase, setPhase] = useState<"idle" | "switching" | "more">("idle");
  const [error, setError] = useState<string | null>(null);
  const [fresh, setFresh] = useState(false);
  const [removing, setRemoving] = useState<FeedItem | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);

  const request = useRef(0);
  const working = useRef(false);
  const filterRef = useRef<FeedFilter>("all");
  const itemsRef = useRef<FeedItem[]>(initial.items);
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    itemsRef.current = items;
  });

  /** Replaces the list with page one of a view. */
  const showFirstPage = useCallback(async (target: FeedFilter) => {
    const id = ++request.current;
    working.current = true;
    setPhase("switching");
    setError(null);
    setFresh(false);
    const result = await attempt(() => loadFeedPageAction({ filter: target, cursor: null }));
    if (id !== request.current) return;
    working.current = false;
    setPhase("idle");
    if (!result.ok) {
      setItems([]);
      setNext(null);
      setError(result.error.message);
      return;
    }
    setItems(result.data.items);
    setNext(result.data.next);
  }, []);

  const changeFilter = (label: string) => {
    const target = filterFromLabel(label);
    if (!target || target === filter) return;
    filterRef.current = target;
    setFilter(target);
    void showFirstPage(target);
  };

  const showFresh = async () => {
    await showFirstPage(filterRef.current);
    window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };

  const loadMore = useCallback(async () => {
    if (working.current || !next) return;
    const id = ++request.current;
    const target = filterRef.current;
    working.current = true;
    setPhase("more");
    const result = await attempt(() => loadFeedPageAction({ filter: target, cursor: next }));
    if (id !== request.current) return;
    working.current = false;
    setPhase("idle");
    if (!result.ok) {
      toast({ title: "More could not be loaded", description: result.error.message, tone: "warning" });
      return;
    }
    setItems((shown) => appendPage(shown, result.data));
    setNext(result.data.next);
  }, [next, toast]);

  const loadMoreRef = useRef(loadMore);
  useEffect(() => {
    loadMoreRef.current = loadMore;
  });

  // Endless scrolling: when the marker under the list comes near the screen, ask for the next page.
  useEffect(() => {
    const node = sentinel.current;
    if (!node || !next) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMoreRef.current();
      },
      { rootMargin: "400px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [next]);

  // Live: the database pokes your own private channel when something new may be in your feed; the page
  // also looks when it comes back into view and on a slow timer. It only ever shows a notice, never moves the list.
  const check = useCallback(async () => {
    if (working.current) return;
    const target = filterRef.current;
    const result = await attempt(() => loadFeedPageAction({ filter: target, cursor: null }));
    if (!result.ok || filterRef.current !== target || working.current) return;
    if (hasNewer(itemsRef.current, result.data.items)) setFresh(true);
  }, []);
  useUserLive(viewerId, check, "feed");

  const toggleReaction = async (item: FeedItem, emoji: string) => {
    const before = { reactions: item.reactions, mine: item.mine };
    setItems((shown) => shown.map((entry) => (entry.id === item.id ? guessReaction(entry, emoji) : entry)));
    const result = await attempt(() => toggleReactionAction({ eventId: item.id, emoji }));
    if (!result.ok) {
      if (result.error.code === "not_found") setItems((shown) => shown.filter((entry) => entry.id !== item.id));
      else setItems((shown) => shown.map((entry) => (entry.id === item.id ? withReactions(entry, before.reactions, before.mine) : entry)));
      toast({ title: "Your reaction was not saved", description: result.error.message, tone: "warning" });
      return;
    }
    setItems((shown) => shown.map((entry) => (entry.id === item.id ? withReactions(entry, result.data.reactions, result.data.mine) : entry)));
  };

  const confirmRemove = async () => {
    if (!removing) return;
    const target = removing;
    setRemoveBusy(true);
    const result = await attempt(() => hideActivityAction({ eventId: target.id }));
    setRemoveBusy(false);
    setRemoving(null);
    if (!result.ok && result.error.code !== "not_found") {
      toast({ title: "That was not removed", description: result.error.message, tone: "warning" });
      return;
    }
    setItems((shown) => shown.filter((entry) => entry.id !== target.id));
    toast({ title: "Removed from your feed", description: "It is gone for everyone, and it will not be posted again.", tone: "success" });
  };

  const empty = EMPTY_TEXT[filter];

  return (
    <div className="mt-8 grid gap-8 xl:grid-cols-[minmax(0,1fr)_20.5rem]">
      <div className="min-w-0 space-y-5">
        <FilterChips label="Feed view" options={FILTER_LABELS} value={FILTER_LABEL[filter]} onChange={changeFilter} />

        <div aria-live="polite" className="min-h-0">
          {fresh ? (
            <button
              type="button"
              onClick={() => void showFresh()}
              className="glass inline-flex items-center gap-2 rounded-full border border-accent/50 px-4 py-2 text-sm font-semibold text-ink transition-colors hover:border-accent"
            >
              <RefreshCw className="size-4" aria-hidden="true" /> New activity. Show it
            </button>
          ) : null}
        </div>

        {phase === "switching" ? (
          <div aria-busy="true" className="space-y-4">
            <span className="sr-only" role="status">
              Loading the feed
            </span>
            {[0, 1, 2].map((n) => (
              <Skeleton key={n} className="h-36 w-full rounded-card" />
            ))}
          </div>
        ) : error ? (
          <EmptyState
            icon={<Newspaper className="size-6" />}
            title="The feed could not be loaded"
            description={error}
            action={
              <Button variant="secondary" onClick={() => void showFirstPage(filter)}>
                Try again
              </Button>
            }
          />
        ) : items.length === 0 ? (
          <EmptyState icon={<Newspaper className="size-6" />} title={empty.title} description={empty.description} action={<Link href="/rooms" className="text-sm font-semibold text-accent-text hover:underline">Browse public rooms</Link>} />
        ) : (
          <ul aria-label="Activity" className="space-y-4">
            <AnimatePresence initial={false}>
              {items.map((item) => (
                <motion.li
                  key={item.id}
                  layout={!reduceMotion}
                  initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97 }}
                  transition={{ duration: reduceMotion ? 0 : 0.25, ease: "easeOut" }}
                >
                  <ActivityCard item={item} viewerId={viewerId} onToggleReaction={toggleReaction} onRemove={setRemoving} />
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}

        {next && phase !== "switching" ? (
          <div ref={sentinel} className="flex justify-center py-4">
            <Button variant="secondary" disabled={phase === "more"} onClick={() => void loadMore()}>
              {phase === "more" ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading
                </>
              ) : (
                "Show more"
              )}
            </Button>
          </div>
        ) : items.length > 0 && phase === "idle" ? (
          <p className="py-4 text-center text-xs text-ink-faint">That is everything from the last 30 days.</p>
        ) : null}
      </div>

      <aside className="order-first min-w-0 space-y-6 xl:order-none" aria-label="Listening now and your privacy">
        <ListeningNow initial={listening} />
        <p className="px-1 text-xs leading-5 text-ink-faint">
          You see what you, your friends and the people you follow do in public rooms. Each person chooses who sees their activity;{" "}
          <Link href="/settings?tab=privacy" className="font-semibold text-accent-text hover:underline">
            choose yours in Settings
          </Link>
          .
        </p>
      </aside>

      <ConfirmDialog
        open={removing !== null}
        onClose={() => (removeBusy ? undefined : setRemoving(null))}
        title="Remove this from your feed?"
        description="It disappears for everyone, including you, and it will not be posted again. Reactions on it are lost."
        confirmLabel="Remove it"
        busyLabel="Removing…"
        busy={removeBusy}
        onConfirm={() => void confirmRemove()}
      >
        {removing ? <Sentence item={removing} viewerId={viewerId} /> : null}
      </ConfirmDialog>
    </div>
  );
}
