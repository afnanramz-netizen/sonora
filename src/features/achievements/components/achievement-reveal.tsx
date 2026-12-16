"use client";

import { motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { CATEGORY_LABEL, RARITY_COLOR, RARITY_LABEL } from "@/lib/achievements/present";
import type { UnseenAchievement } from "@/lib/achievements/types";

import { getUnseenAchievementsAction, markAchievementsSeenAction } from "../actions";
import { AchievementBadge } from "./achievement-badge";
import { attempt } from "@/lib/actions/attempt";

const CHECK_EVERY_MS = 60_000;
const FIRST_CHECK_MS = 4_000;

/**
 * The "Achievement unlocked" moment. Looks for unlocks you have not seen when SONORA
 * opens, then once a minute while the page is visible, and shows each one with an
 * animated medal. It only READS what the database has already decided and marks it
 * seen: it can never unlock, change or claim anything. If the server has not had the
 * achievements update, or you are signed out, it quietly stops looking.
 */
export function AchievementReveal() {
  const [queue, setQueue] = useState<UnseenAchievement[]>([]);
  const dismissed = useRef(new Set<string>());
  const stopped = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      if (stopped.current || document.visibilityState !== "visible") return;
      const result = await attempt(() => getUnseenAchievementsAction());
      if (cancelled) return;
      if (!result.ok) {
        if (result.error.code === "unavailable" || result.error.code === "unauthenticated") stopped.current = true;
        return;
      }
      setQueue((current) => {
        const known = new Set(current.map((item) => item.code));
        const fresh = result.data.items.filter((item) => !known.has(item.code) && !dismissed.current.has(item.code));
        return fresh.length > 0 ? [...current, ...fresh] : current;
      });
    };
    const first = window.setTimeout(() => void check(), FIRST_CHECK_MS);
    const timer = window.setInterval(() => void check(), CHECK_EVERY_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const current = queue[0] ?? null;
  const dismiss = () => {
    if (!current) return;
    dismissed.current.add(current.code);
    setQueue((items) => items.slice(1));
    void markAchievementsSeenAction({ codes: [current.code] });
  };

  if (!current) return null;
  return <RevealModal item={current} more={queue.length - 1} onDismiss={dismiss} />;
}

/** The unlocked moment itself: an animated medal, its name, how rare it is and what it was for. */
export function RevealModal({ item: current, more, onDismiss: dismiss }: { item: UnseenAchievement; more: number; onDismiss: () => void }) {
  const reduceMotion = useReducedMotion();
  const colors = RARITY_COLOR[current.rarity];

  return (
    <Modal open onClose={dismiss} title="Achievement unlocked" description={more > 0 ? `${more} more after this one.` : undefined} size="sm">
      <div className="flex flex-col items-center text-center">
        <motion.div
          key={current.code}
          initial={reduceMotion ? false : { scale: 0.4, rotate: -18, opacity: 0 }}
          animate={{ scale: 1, rotate: 0, opacity: 1 }}
          transition={{ type: "spring", stiffness: 180, damping: 14 }}
          className="relative mt-2"
        >
          {reduceMotion ? null : (
            <motion.span
              aria-hidden="true"
              className="absolute inset-0 rounded-full"
              style={{ boxShadow: `0 0 0 2px ${colors.ring}` }}
              initial={{ scale: 1, opacity: 0.7 }}
              animate={{ scale: 1.9, opacity: 0 }}
              transition={{ duration: 1.6, repeat: 2, ease: "easeOut", delay: 0.35 }}
            />
          )}
          <AchievementBadge code={current.code} category={current.category} rarity={current.rarity} size="xl" label={current.name} />
        </motion.div>
        <motion.div initial={reduceMotion ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25, duration: 0.4 }} className="mt-5">
          <p className="text-xs font-semibold tracking-[0.16em] uppercase" style={{ color: colors.text }}>
            {RARITY_LABEL[current.rarity]} · {CATEGORY_LABEL[current.category]}
          </p>
          <h3 className="mt-1 font-display text-3xl text-ink">{current.name}</h3>
          <p className="mt-2 max-w-xs text-sm leading-6 text-ink-muted">{current.description}</p>
        </motion.div>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button onClick={dismiss}>{more > 0 ? "Next" : "Nice"}</Button>
          <Link href="/achievements" onClick={dismiss} className="inline-flex items-center rounded-full px-4 py-2 text-sm font-semibold text-accent-text hover:underline">
            See all achievements
          </Link>
        </div>
      </div>
    </Modal>
  );
}
