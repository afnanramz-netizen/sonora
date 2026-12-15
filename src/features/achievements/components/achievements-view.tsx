"use client";

import { Trophy } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useState } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterChips } from "@/components/ui/filter-chips";
import { GlassCard } from "@/components/ui/glass-card";
import { CATEGORY_LABEL, RARITY_COLOR, RARITY_LABEL, collectionOrder, filterByCategory, historyOrder, isUnlocked, progressPercent, progressText, summarize } from "@/lib/achievements/present";
import { ACHIEVEMENT_CATEGORIES, type AchievementCategory, type AchievementItem } from "@/lib/achievements/types";
import { cn } from "@/lib/utils/cn";

import { AchievementBadge } from "./achievement-badge";

const ALL = "All";
const CATEGORY_BY_LABEL = new Map(ACHIEVEMENT_CATEGORIES.map((category) => [CATEGORY_LABEL[category], category] as const));

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const formatDate = (iso: string) => dateFormat.format(new Date(iso));

function Card({ item, index }: { item: AchievementItem; index: number }) {
  const reduceMotion = useReducedMotion();
  const unlocked = isUnlocked(item);
  const colors = RARITY_COLOR[item.rarity];
  return (
    <motion.li
      initial={reduceMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay: Math.min(0.4, index * 0.04), ease: "easeOut" }}
      className={cn("glass flex gap-4 rounded-card p-5", !unlocked && "bg-transparent")}
    >
      <AchievementBadge code={item.code} category={item.category} rarity={item.rarity} locked={!unlocked} size="lg" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold tracking-[0.14em] uppercase" style={{ color: colors.text }}>
          {RARITY_LABEL[item.rarity]} · {CATEGORY_LABEL[item.category]}
        </p>
        <h3 className="mt-0.5 flex flex-wrap items-center gap-2 text-lg font-bold text-ink">
          {item.name}
          {unlocked && !item.seen ? <span className="rounded-full border border-accent/40 bg-accent/10 px-2 py-0.5 text-[11px] font-semibold text-accent-text">New</span> : null}
        </h3>
        <p className="mt-1 text-sm leading-6 text-ink-muted">{item.description}</p>
        {unlocked ? (
          <p className="mt-3 text-sm font-semibold text-success">Unlocked {formatDate(item.unlockedAt!)}</p>
        ) : (
          <div className="mt-3">
            <div className="h-2 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-valuemin={0} aria-valuemax={item.target} aria-valuenow={item.progress} aria-label={`${item.name}: ${progressText(item)}`}>
              <div className="h-full rounded-full" style={{ width: `${Math.max(item.progress > 0 ? 6 : 0, progressPercent(item))}%`, background: colors.ring }} />
            </div>
            <p className="mt-1.5 text-xs text-ink-muted tabular-nums">{progressText(item)}</p>
          </div>
        )}
      </div>
    </motion.li>
  );
}

/**
 * Your collection: every achievement with real progress, earned ones first, a
 * filter by category and the history of what you unlocked and when. Everything is
 * measured by SONORA from your real activity; nothing here can be claimed.
 */
export function AchievementsView({ items }: { items: readonly AchievementItem[] }) {
  const [filter, setFilter] = useState<string>(ALL);
  const category: AchievementCategory | "all" = CATEGORY_BY_LABEL.get(filter) ?? "all";
  const summary = summarize(items);
  const shown = filterByCategory(collectionOrder(items), category);
  const history = historyOrder(items);
  const categoriesPresent = ACHIEVEMENT_CATEGORIES.filter((entry) => items.some((item) => item.category === entry));

  return (
    <div>
      <PageHeader title="Achievements" description="Earned from what you really do in SONORA. The server checks every one from its own records: nothing can be claimed or submitted." />

      <GlassCard as="section" strong aria-labelledby="summary-heading" className="mt-8 p-6 sm:p-8">
        <h2 id="summary-heading" className="text-sm font-semibold tracking-wide text-ink-faint uppercase">
          Your collection
        </h2>
        <p className="mt-2 font-display text-5xl text-ink tabular-nums">
          {summary.unlocked} <span className="text-2xl text-ink-muted">of {summary.total} unlocked</span>
        </p>
        <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-ink/10" aria-hidden="true">
          <div className="h-full rounded-full bg-[image:var(--btn-bg)]" style={{ width: `${summary.total === 0 ? 0 : Math.round((summary.unlocked / summary.total) * 100)}%` }} />
        </div>
        <ul className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm" aria-label="Unlocked by rarity">
          {(["common", "uncommon", "rare", "epic"] as const).map((rarity) => {
            const total = items.filter((item) => item.rarity === rarity).length;
            if (total === 0) return null;
            const done = items.filter((item) => item.rarity === rarity && isUnlocked(item)).length;
            return (
              <li key={rarity} className="flex items-center gap-2 text-ink-muted">
                <span className="size-2.5 rounded-full" style={{ background: RARITY_COLOR[rarity].ring }} aria-hidden="true" />
                {RARITY_LABEL[rarity]}: <strong className="text-ink tabular-nums">{done} of {total}</strong>
              </li>
            );
          })}
        </ul>
      </GlassCard>

      <div className="mt-6">
        <FilterChips label="Filter by category" options={[ALL, ...categoriesPresent.map((entry) => CATEGORY_LABEL[entry])]} value={filter} onChange={setFilter} />
      </div>

      <ul className="mt-4 grid gap-4 lg:grid-cols-2" aria-label="Achievements">
        {shown.map((item, index) => (
          <Card key={item.code} item={item} index={index} />
        ))}
      </ul>

      <GlassCard as="section" aria-labelledby="history-heading" padded className="mt-8">
        <h2 id="history-heading" className="text-lg font-bold text-ink">
          History
        </h2>
        {history.length === 0 ? (
          <div className="mt-4">
            <EmptyState icon={<Trophy className="size-6" />} title="Nothing unlocked yet" description="Listen in a room, make a friend or start a room of your own, and your first achievement appears here." className="border-0 bg-transparent py-6 shadow-none" />
          </div>
        ) : (
          <ol className="mt-4 space-y-1">
            {history.map((item) => (
              <li key={item.code} className="flex items-center gap-3 rounded-xl px-1 py-2">
                <AchievementBadge code={item.code} category={item.category} rarity={item.rarity} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink">{item.name}</span>
                  <span className="block truncate text-xs text-ink-muted">{RARITY_LABEL[item.rarity]}</span>
                </span>
                <time dateTime={item.unlockedAt!} className="shrink-0 text-xs text-ink-faint tabular-nums">
                  {formatDate(item.unlockedAt!)}
                </time>
              </li>
            ))}
          </ol>
        )}
      </GlassCard>
    </div>
  );
}
