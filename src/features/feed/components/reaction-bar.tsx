"use client";

import { REACTION_LABEL, type ReactionEmoji } from "@/lib/messaging/reactions";
import { QUICK_REACTIONS, type FeedItem } from "@/lib/feed/types";
import { cn } from "@/lib/utils/cn";

/**
 * The reaction buttons under an item: four to give, plus any other reaction
 * people have already left (so it can be taken back). A pressed button is yours.
 * The counts are what the database says; a press shows at once and is then
 * corrected by the server's answer.
 */
export function ReactionBar({ item, onToggle }: { item: FeedItem; onToggle: (item: FeedItem, emoji: string) => void }) {
  const quick = QUICK_REACTIONS as readonly string[];
  const emojis = [...quick, ...Object.keys(item.reactions).filter((emoji) => !quick.includes(emoji))];
  return (
    <div role="group" aria-label="Reactions" className="mt-4 flex flex-wrap gap-2">
      {emojis.map((emoji) => {
        const n = item.reactions[emoji] ?? 0;
        const mine = item.mine.includes(emoji);
        const name = REACTION_LABEL[emoji as ReactionEmoji] ?? "reaction";
        return (
          <button
            key={emoji}
            type="button"
            aria-pressed={mine}
            aria-label={n > 0 ? `${name}, ${n}` : name}
            onClick={() => onToggle(item, emoji)}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition-[background-color,border-color,color] duration-200",
              mine ? "border-accent/60 bg-accent/15 text-ink" : "border-border text-ink-muted hover:border-accent/40 hover:text-ink",
            )}
          >
            <span aria-hidden="true">{emoji}</span>
            {n > 0 ? <span className="text-xs font-semibold tabular-nums">{n}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
