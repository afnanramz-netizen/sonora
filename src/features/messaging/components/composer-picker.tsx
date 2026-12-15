"use client";

import { Loader2, Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { describeChatError } from "@/lib/messaging/errors";
import { EMOJI_CATEGORIES, addRecentEmoji, searchEmoji } from "@/lib/messaging/emoji-data";
import { cleanGifQuery, gifImageUrl, parseGifRefs, type GifRef } from "@/lib/messaging/gifs";
import { STICKERS } from "@/lib/messaging/stickers";
import { cn } from "@/lib/utils/cn";

import { callRoute } from "../engine/rpc";
import { StickerArt } from "./sticker-art";

type Tab = "emoji" | "stickers" | "gifs";
const TABS: { id: Tab; label: string }[] = [
  { id: "emoji", label: "Emoji" },
  { id: "stickers", label: "Stickers" },
  { id: "gifs", label: "GIFs" },
];

const RECENT_KEY = "sonora-recent-emoji";

function readRecent(): string[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string").slice(0, 24) : [];
  } catch {
    return [];
  }
}
function writeRecent(list: readonly string[]) {
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // Private browsing or a full disk: recents are only a nicety.
  }
}

// ---------------------------------------------------------------------------
function EmojiPanel({ onEmoji }: { onEmoji: (emoji: string) => void }) {
  const [query, setQuery] = useState("");
  // Read once when the picker opens (it only exists after a click, so there is no server copy to match).
  const [recent, setRecent] = useState<string[]>(readRecent);
  const [category, setCategory] = useState(recent.length > 0 ? "recent" : EMOJI_CATEGORIES[0]!.id);
  const searchId = useId();
  const searching = query.trim() !== "";
  const shown = searching
    ? searchEmoji(query)
    : category === "recent"
      ? recent.map((emoji) => ({ emoji, name: "recently used" }))
      : (EMOJI_CATEGORIES.find((item) => item.id === category)?.emoji ?? []);

  const pick = (emoji: string) => {
    const next = addRecentEmoji(recent, emoji);
    setRecent(next);
    writeRecent(next);
    onEmoji(emoji);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-3 pt-2">
        <label htmlFor={searchId} className="sr-only">
          Search emoji
        </label>
        <div className="flex h-9 items-center gap-2 rounded-full border border-control-edge bg-ink/5 px-3 focus-within:border-accent">
          <Search className="size-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
          <input id={searchId} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search emoji" maxLength={30} className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-faint" />
          {query ? (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear emoji search" className="inline-flex size-5 items-center justify-center rounded-full text-ink-muted hover:bg-ink/10">
              <X className="size-3" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
      {!searching ? (
        <div role="tablist" aria-label="Emoji groups" className="flex gap-0.5 overflow-x-auto px-2 pt-2 pb-1">
          {recent.length > 0 ? (
            <button type="button" role="tab" aria-selected={category === "recent"} aria-label="Recently used" title="Recently used" onClick={() => setCategory("recent")} className={cn("inline-flex size-8 shrink-0 items-center justify-center rounded-full text-base", category === "recent" ? "bg-accent/20" : "hover:bg-ink/10")}>
              <span aria-hidden="true">🕘</span>
            </button>
          ) : null}
          {EMOJI_CATEGORIES.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={category === item.id} aria-label={item.label} title={item.label} onClick={() => setCategory(item.id)} className={cn("inline-flex size-8 shrink-0 items-center justify-center rounded-full text-base", category === item.id ? "bg-accent/20" : "hover:bg-ink/10")}>
              <span aria-hidden="true">{item.icon}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2" role="group" aria-label={searching ? "Search results" : "Emoji"}>
        {searching && shown.length === 0 ? <p className="px-2 py-6 text-center text-sm text-ink-muted">No emoji match “{query.trim()}”.</p> : null}
        <div className="grid grid-cols-[repeat(auto-fill,2.5rem)] gap-0.5">
          {shown.map((entry) => (
            <button key={entry.emoji} type="button" onClick={() => pick(entry.emoji)} aria-label={entry.name.split(" ").slice(0, 3).join(" ")} title={entry.name.split(" ").slice(0, 3).join(" ")} className="inline-flex size-10 items-center justify-center rounded-lg text-xl transition-transform hover:scale-125 hover:bg-ink/10 focus-visible:scale-125 focus-visible:bg-ink/10">
              <span aria-hidden="true">{entry.emoji}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
function StickerPanel({ onSticker }: { onSticker: (id: string) => void }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-2">
      <p className="px-1 pb-2 text-xs text-ink-muted">Tap a sticker to send it at once.</p>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(4.75rem,1fr))] gap-1.5">
        {STICKERS.map((sticker) => (
          <li key={sticker.id}>
            <button type="button" onClick={() => onSticker(sticker.id)} aria-label={`Send the sticker ${sticker.label}`} title={sticker.label} className="flex w-full items-center justify-center rounded-xl p-1 transition-transform hover:scale-105 hover:bg-ink/10 focus-visible:scale-105 focus-visible:bg-ink/10">
              <StickerArt id={sticker.id} size={72} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
type GifState = { status: "loading" | "ready" | "failed"; items: GifRef[]; next: number | null; error: string | null; unavailable: boolean };

function GifPanel({ onGif }: { onGif: (gif: GifRef) => void }) {
  const [query, setQuery] = useState("");
  const [state, setState] = useState<GifState>({ status: "loading", items: [], next: null, error: null, unavailable: false });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(0);
  const searchId = useId();

  const load = (term: string, offset: number) => {
    const ticket = ++latest.current;
    setState((current) => ({ ...current, status: "loading", error: null, items: offset === 0 ? [] : current.items }));
    callRoute<{ items?: unknown; next?: unknown }>((input, init) => fetch(input, init), `/api/v1/chat/gifs?q=${encodeURIComponent(term)}&offset=${offset}`, { method: "GET" }).then(
      (page) => {
        if (ticket !== latest.current) return;
        const items = parseGifRefs(page.items);
        setState((current) => ({ status: "ready", items: offset === 0 ? items : [...current.items, ...items.filter((item) => !current.items.some((known) => known.id === item.id))], next: typeof page.next === "number" ? page.next : null, error: null, unavailable: false }));
      },
      (error: unknown) => {
        if (ticket !== latest.current) return;
        const failure = describeChatError(error);
        const unavailable = (error as { status?: number }).status === 503 && /not set up/i.test((error as Error).message);
        setState((current) => ({ ...current, status: "failed", error: failure.message, unavailable }));
      },
    );
  };

  // Popular GIFs when the tab opens (started on the next tick, not from the effect itself).
  useEffect(() => {
    const first = setTimeout(() => load("", 0), 0);
    return () => {
      clearTimeout(first);
      clearTimeout(timer.current);
    };
    // Runs once when the tab opens.
  }, []);

  const onChange = (value: string) => {
    setQuery(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => load(cleanGifQuery(value), 0), 400);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-3 pt-2">
        <label htmlFor={searchId} className="sr-only">
          Search GIFs
        </label>
        <div className="flex h-9 items-center gap-2 rounded-full border border-control-edge bg-ink/5 px-3 focus-within:border-accent">
          <Search className="size-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
          <input id={searchId} value={query} onChange={(event) => onChange(event.target.value)} placeholder="Search GIFs" maxLength={50} className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-faint" />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2" aria-live="polite">
        {state.status === "failed" ? (
          <div role="alert" className="px-3 py-6 text-center text-sm text-ink-muted">
            {state.unavailable ? "GIFs are not set up on this server yet. Stickers and emoji work." : state.error}
            {!state.unavailable ? (
              <button type="button" onClick={() => load(cleanGifQuery(query), 0)} className="mt-3 block w-full font-semibold text-accent-text underline">
                Try again
              </button>
            ) : null}
          </div>
        ) : null}
        {state.status === "loading" && state.items.length === 0 ? (
          <div className="grid grid-cols-2 gap-1.5" aria-label="Loading GIFs">
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <span key={index} className="h-24 animate-pulse rounded-lg bg-ink/10" />
            ))}
          </div>
        ) : null}
        {state.status === "ready" && state.items.length === 0 ? <p className="px-3 py-6 text-center text-sm text-ink-muted">No GIFs found for “{query.trim()}”.</p> : null}
        <ul className="columns-2 gap-1.5">
          {state.items.map((gif) => (
            <li key={gif.id} className="mb-1.5 break-inside-avoid">
              <button type="button" onClick={() => onGif(gif)} aria-label={`Send the GIF${gif.title ? `: ${gif.title}` : ""}`} className="block w-full overflow-hidden rounded-lg bg-ink/10 transition-transform hover:scale-[1.02] focus-visible:scale-[1.02]">
                {/* eslint-disable-next-line @next/next/no-img-element -- a small GIF from GIPHY, which Next's image optimizer should not copy */}
                <img src={gifImageUrl(gif.id)} alt={gif.title ?? "GIF"} width={gif.width} height={gif.height} loading="lazy" referrerPolicy="no-referrer" className="block h-auto w-full" style={{ aspectRatio: `${gif.width} / ${gif.height}` }} />
              </button>
            </li>
          ))}
        </ul>
        {state.status === "ready" && state.next !== null ? (
          <div className="flex justify-center pt-1">
            <button type="button" onClick={() => load(cleanGifQuery(query), state.next!)} className="rounded-full border border-border bg-ink/5 px-4 py-1.5 text-xs font-semibold text-ink-muted hover:bg-ink/10 hover:text-ink">
              Show more
            </button>
          </div>
        ) : null}
        {state.status === "loading" && state.items.length > 0 ? (
          <p className="flex justify-center py-2 text-ink-muted">
            <Loader2 className="size-4 animate-spin" aria-label="Loading more" />
          </p>
        ) : null}
      </div>
      <p className="border-t border-border px-3 py-1.5 text-[11px] text-ink-faint">
        <a href="https://giphy.com" target="_blank" rel="noopener noreferrer" className="font-semibold hover:text-ink">
          Powered by GIPHY
        </a>
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
/**
 * The panel above the message box with three tabs. Emoji go into the text at the caret and the
 * panel stays open for more; a sticker or a GIF is sent at once as its own message.
 */
export function ComposerPicker({ onEmoji, onSticker, onGif, onClose, mediaDisabled }: { onEmoji: (emoji: string) => void; onSticker: (id: string) => void; onGif: (gif: GifRef) => void; onClose: () => void; mediaDisabled: boolean }) {
  const [tab, setTab] = useState<Tab>("emoji");
  const panelId = useId();
  const tabButtons = useRef<Record<string, HTMLButtonElement | null>>({});

  const onTabKey = (event: React.KeyboardEvent, index: number) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const next = TABS[(index + (event.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length]!;
    setTab(next.id);
    tabButtons.current[next.id]?.focus();
  };

  return (
    <div
      className="glass-strong absolute inset-x-0 bottom-full z-30 mb-2 flex h-80 max-h-[60vh] animate-rise flex-col overflow-hidden rounded-card"
      role="dialog"
      aria-label="Emoji, stickers and GIFs"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div role="tablist" aria-label="What to add" className="flex items-center gap-1 border-b border-border px-2 py-1.5">
        {TABS.map((item, index) => (
          <button
            key={item.id}
            ref={(element) => {
              tabButtons.current[item.id] = element;
            }}
            type="button"
            role="tab"
            id={`${panelId}-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`${panelId}-panel`}
            tabIndex={tab === item.id ? 0 : -1}
            onClick={() => setTab(item.id)}
            onKeyDown={(event) => onTabKey(event, index)}
            className={cn("rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors", tab === item.id ? "bg-accent/20 text-ink" : "text-ink-muted hover:bg-ink/10 hover:text-ink")}
          >
            {item.label}
          </button>
        ))}
        <button type="button" onClick={onClose} aria-label="Close" className="ml-auto inline-flex size-8 items-center justify-center rounded-full text-ink-muted hover:bg-ink/10 hover:text-ink">
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      <div id={`${panelId}-panel`} role="tabpanel" aria-labelledby={`${panelId}-${tab}`} className="flex min-h-0 flex-1 flex-col">
        {tab === "emoji" ? <EmojiPanel onEmoji={onEmoji} /> : mediaDisabled ? <p className="px-4 py-10 text-center text-sm text-ink-muted">Stickers and GIFs cannot be sent right now.</p> : tab === "stickers" ? <StickerPanel onSticker={onSticker} /> : <GifPanel onGif={onGif} />}
      </div>
    </div>
  );
}
