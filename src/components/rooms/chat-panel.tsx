"use client";

import { Send } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { Avatar } from "@/components/ui/avatar";
import { formatRelativeMinutes } from "@/lib/format";
import { cn } from "@/lib/utils/cn";
import type { ChatMessage, UserSummary } from "@/types/content";

const MAX_LENGTH = 300;

/**
 * Room chat. Messages live in the page's memory only: they are not sent
 * anywhere, are not saved, and disappear when you leave. New messages are
 * announced politely to screen readers.
 */
export function ChatPanel({
  messages,
  selfId,
  resolveUser,
  onSend,
  className,
}: {
  messages: readonly ChatMessage[];
  selfId: string;
  resolveUser: (id: string) => UserSummary | undefined;
  onSend: (text: string) => void;
  className?: string;
}) {
  const [draft, setDraft] = useState("");
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages.length]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    onSend(text.slice(0, MAX_LENGTH));
    setDraft("");
  }

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <ul
        ref={listRef}
        role="log"
        aria-live="polite"
        aria-label="Room chat"
        className="min-h-0 flex-1 space-y-4 overflow-y-auto px-1 pb-3"
      >
        {messages.map((message) => {
          const author = resolveUser(message.authorId);
          const own = message.authorId === selfId;
          return (
            <li key={message.id} className={cn("flex items-end gap-2.5", own && "flex-row-reverse")}>
              {author ? <Avatar name={author.name} hue={author.hue} size="sm" /> : null}
              <div className={cn("min-w-0 max-w-[85%]", own && "text-right")}>
                <p className="text-xs text-ink-muted">
                  <span className="font-bold text-ink">{own ? "You" : author?.name ?? "Someone"}</span>
                  <span className="text-ink-faint"> · {formatRelativeMinutes(message.minutesAgo)}</span>
                </p>
                <p
                  className={cn(
                    "mt-1 inline-block rounded-2xl px-3.5 py-2 text-left text-sm leading-5 break-words",
                    own
                      ? "rounded-br-md bg-[image:var(--btn-bg)] text-[color:var(--btn-ink)]"
                      : "rounded-bl-md border border-border bg-ink/5 text-ink",
                  )}
                >
                  {message.text}
                </p>
              </div>
            </li>
          );
        })}
      </ul>

      <form onSubmit={handleSubmit} className="glass mt-auto flex items-center gap-2 rounded-full p-1.5 pl-4">
        <label htmlFor="room-chat-input" className="sr-only">
          Message the room
        </label>
        <input
          id="room-chat-input"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={MAX_LENGTH}
          autoComplete="off"
          placeholder="Say something nice..."
          className="h-9 min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-faint"
        />
        <button
          type="submit"
          disabled={draft.trim() === ""}
          aria-label="Send message"
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[image:var(--btn-bg)] text-[color:var(--btn-ink)] shadow-[var(--btn-shadow)] transition-[opacity,transform] active:scale-95 disabled:opacity-40"
        >
          <Send className="size-4" aria-hidden="true" />
        </button>
      </form>
      <p className="mt-2 px-2 text-[11px] text-ink-faint">Demo chat. Messages stay on this page and are not saved.</p>
    </div>
  );
}
