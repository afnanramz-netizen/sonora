"use client";

import { Clock, X } from "lucide-react";

/**
 * Searches this browser made before. They are stored only in this browser and
 * never sent to SONORA's servers, so the list says "on this device".
 */
export function RecentSearches({
  items,
  heading,
  onPick,
  onRemove,
  onClear,
}: {
  items: readonly string[];
  /** Shown above the chips. Omit for the compact row under the search bar. */
  heading?: string;
  onPick: (query: string) => void;
  onRemove: (query: string) => void;
  onClear?: () => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-2">
      {heading ? (
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold tracking-wide text-ink-muted">{heading}</h2>
          {onClear ? (
            <button type="button" onClick={onClear} className="inline-flex min-h-6 items-center text-sm font-semibold text-accent-text hover:text-ink">
              Clear all
            </button>
          ) : null}
        </div>
      ) : null}
      <ul className="flex flex-wrap gap-2" aria-label="Recent searches on this device">
        {items.map((item) => (
          <li key={item} className="glass flex items-center rounded-full">
            <button
              type="button"
              onClick={() => onPick(item)}
              className="flex h-10 max-w-64 items-center gap-2 rounded-full pr-2 pl-4 text-sm font-semibold text-ink transition-colors hover:text-accent-text"
            >
              <Clock className="size-4 shrink-0 text-ink-faint" aria-hidden="true" />
              <span className="truncate">{item}</span>
            </button>
            <button
              type="button"
              onClick={() => onRemove(item)}
              aria-label={`Remove ${item} from recent searches`}
              className="mr-1 flex size-8 items-center justify-center rounded-full text-ink-faint transition-colors hover:bg-ink/10 hover:text-ink"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
