"use client";

import { Search as SearchIcon, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { Avatar } from "@/components/ui/avatar";
import { RelativeTime } from "@/components/ui/relative-time";
import { describeChatError } from "@/lib/messaging/errors";
import { shorten } from "@/lib/messaging/thread-state";
import { avatarPublicUrl, hueFromId } from "@/lib/profiles/profile";
import type { SearchHit } from "@/lib/messaging/types";

import { useInbox } from "../chat-provider";

const DEBOUNCE_MS = 350;

/** Highlights where the search words appear in a short piece of text (plain text only, never markup). */
function Marked({ text, query }: { text: string; query: string }) {
  const needle = query.trim().toLowerCase();
  const at = needle ? text.toLowerCase().indexOf(needle) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark className="rounded bg-accent/30 px-0.5 text-ink">{text.slice(at, at + needle.length)}</mark>
      {text.slice(at + needle.length)}
    </>
  );
}

/**
 * Searches message text and shared file names. Only what the person is allowed to
 * read is searched (the database decides), newest first, a page at a time.
 */
export function ChatSearch({
  scope,
  supabaseUrl,
  onOpen,
  onClose,
  showWhere = false,
  autoFocus = true,
  initialQuery = "",
}: {
  scope: { roomId?: string; conversationId?: string };
  supabaseUrl: string;
  onOpen: (hit: SearchHit) => void;
  onClose?: () => void;
  /** Say which room or conversation each result is from (global search). */
  showWhere?: boolean;
  autoFocus?: boolean;
  /** Start with this text already searched. */
  initialQuery?: string;
}) {
  const { controller } = useInbox();
  const [query, setQuery] = useState(initialQuery);
  const [state, setState] = useState<{ status: "idle" | "loading" | "done" | "failed"; hits: SearchHit[]; hasMore: boolean; error: string | null; forQuery: string }>({ status: "idle", hits: [], hasMore: false, error: null, forQuery: "" });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(0);
  const inputId = useId();


  const run = (term: string, before: number | null) => {
    const ticket = ++latest.current;
    setState((current) => ({ ...current, status: "loading", error: null }));
    controller.search(term, scope, before).then(
      (page) => {
        if (ticket !== latest.current) return;
        setState((current) => ({
          status: "done",
          hits: before === null ? page.results : [...current.hits, ...page.results],
          hasMore: page.hasMore,
          error: null,
          forQuery: term,
        }));
      },
      (error: unknown) => {
        if (ticket !== latest.current) return;
        setState((current) => ({ ...current, status: "failed", error: describeChatError(error).message }));
      },
    );
  };

  useEffect(() => {
    // An opening search starts on the next tick (a timer, not straight from this effect).
    const term = initialQuery.trim();
    if (term.length >= 2) timer.current = setTimeout(() => run(term, null), 0);
    return () => clearTimeout(timer.current);
    // Runs once when the search opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onChange = (value: string) => {
    setQuery(value);
    clearTimeout(timer.current);
    const term = value.trim();
    if (term.length < 2) {
      latest.current += 1;
      setState({ status: "idle", hits: [], hasMore: false, error: null, forQuery: "" });
      return;
    }
    timer.current = setTimeout(() => run(term, null), DEBOUNCE_MS);
  };

  const term = query.trim();
  const last = state.hits[state.hits.length - 1];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 px-3 pt-3">
        <label htmlFor={inputId} className="sr-only">
          Search messages and files
        </label>
        <div className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-full border border-control-edge bg-ink/5 px-3 focus-within:border-accent">
          <SearchIcon className="size-4 shrink-0 text-ink-muted" aria-hidden="true" />
          <input
            id={inputId}
            value={query}
            autoFocus={autoFocus}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") onClose?.();
            }}
            placeholder="Search messages and file names"
            maxLength={100}
            className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-faint"
          />
          {query ? (
            <button type="button" onClick={() => onChange("")} aria-label="Clear search" className="inline-flex size-6 items-center justify-center rounded-full text-ink-muted hover:bg-ink/10">
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
        {onClose ? (
          <button type="button" onClick={onClose} className="rounded-full px-3 py-2 text-xs font-semibold text-ink-muted hover:bg-ink/10 hover:text-ink">
            Done
          </button>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-3" aria-live="polite">
        {term.length < 2 && state.status === "idle" ? <p className="px-3 py-6 text-center text-sm text-ink-muted">Type at least 2 letters. Only chats you are in are searched.</p> : null}
        {state.status === "loading" && state.hits.length === 0 ? <p className="px-3 py-6 text-center text-sm text-ink-muted">Searching…</p> : null}
        {state.status === "failed" ? (
          <p role="alert" className="px-3 py-6 text-center text-sm text-danger">
            {state.error}
          </p>
        ) : null}
        {state.status === "done" && state.hits.length === 0 ? <p className="px-3 py-6 text-center text-sm text-ink-muted">Nothing found for “{state.forQuery}”.</p> : null}

        <ul className="space-y-1">
          {state.hits.map((hit) => {
            const m = hit.message;
            const fileHit = m.attachments.find((file) => file.fileName.toLowerCase().includes(term.toLowerCase()));
            return (
              <li key={m.id}>
                <button type="button" onClick={() => onOpen(hit)} className="flex w-full items-start gap-2.5 rounded-control px-2.5 py-2 text-left hover:bg-ink/10 focus-visible:bg-ink/10">
                  <Avatar name={m.sender.displayName} hue={hueFromId(m.sender.id)} src={avatarPublicUrl(supabaseUrl, m.sender.avatarPath)} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2 text-xs">
                      <span className="truncate font-semibold text-ink">{m.sender.displayName}</span>
                      {showWhere ? <span className="truncate text-accent-text">{hit.context.kind === "room" ? (hit.context.roomName ?? "A room") : `Direct · ${hit.context.otherName ?? "Message"}`}</span> : null}
                      <RelativeTime iso={m.createdAt} className="ml-auto shrink-0 text-ink-faint" />
                    </span>
                    {m.body ? (
                      <span className="mt-0.5 block text-sm leading-5 break-words text-ink-muted">
                        <Marked text={shorten(m.body, 160)} query={term} />
                      </span>
                    ) : null}
                    {fileHit ? (
                      <span className="mt-0.5 block truncate text-xs text-ink-muted">
                        File: <Marked text={fileHit.fileName} query={term} />
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        {state.hasMore && last ? (
          <div className="flex justify-center pt-3">
            <button type="button" disabled={state.status === "loading"} onClick={() => run(state.forQuery, last.message.seq)} className="rounded-full border border-border bg-ink/5 px-4 py-1.5 text-xs font-semibold text-ink-muted hover:bg-ink/10 hover:text-ink disabled:opacity-60">
              {state.status === "loading" ? "Loading…" : "Show more results"}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
