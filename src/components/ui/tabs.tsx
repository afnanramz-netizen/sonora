"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

export interface TabItem {
  id: string;
  label: ReactNode;
}

/** Ids that tie a tab to its panel. Use the same prefix for both. */
export const tabId = (prefix: string, id: string) => `${prefix}-tab-${id}`;
export const panelId = (prefix: string, id: string) => `${prefix}-panel-${id}`;

/**
 * Accessible tab list: arrow keys move between tabs, Home/End jump to the
 * ends, only the selected tab is in the tab order. The parent renders the
 * panel with role="tabpanel", id={panelId(prefix, value)} and
 * aria-labelledby={tabId(prefix, value)}.
 */
export function Tabs({
  tabs,
  value,
  onChange,
  prefix,
  label,
  variant = "pill",
  className,
}: {
  tabs: readonly TabItem[];
  value: string;
  onChange: (id: string) => void;
  prefix: string;
  label: string;
  variant?: "pill" | "underline";
  className?: string;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = tabs.findIndex((tab) => tab.id === value);
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;

    event.preventDefault();
    const target = tabs[next];
    if (target) {
      onChange(target.id);
      refs.current[next]?.focus();
    }
  }

  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn(
        "flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        variant === "pill" && "glass w-fit max-w-full rounded-full p-1",
        variant === "underline" && "border-b border-border",
        className,
      )}
    >
      {tabs.map((tab, index) => {
        const selected = tab.id === value;
        return (
          <button
            key={tab.id}
            ref={(element) => {
              refs.current[index] = element;
            }}
            type="button"
            role="tab"
            id={tabId(prefix, tab.id)}
            aria-selected={selected}
            aria-controls={panelId(prefix, tab.id)}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.id)}
            className={cn(
              "shrink-0 text-sm font-semibold transition-colors duration-200",
              variant === "pill" &&
                "h-10 rounded-full px-5 " +
                  (selected
                    ? "bg-[image:var(--btn-bg)] text-[color:var(--btn-ink)] shadow-[var(--btn-shadow)]"
                    : "text-ink-muted hover:text-ink"),
              variant === "underline" &&
                "-mb-px h-11 border-b-2 px-4 " +
                  (selected
                    ? "border-accent-hi text-ink [border-color:var(--accent-text)]"
                    : "border-transparent text-ink-muted hover:text-ink"),
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
