"use client";

import { ArrowDown, Loader2, MessageSquareText } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";

import type { ThreadController, ThreadSnapshot } from "@/features/messaging/engine/thread-controller";
import { describeTyping } from "@/lib/messaging/text";
import { continuesGroup, dayLabel, deliveryOf, isNearBottom, newestSeq, startsNewDay } from "@/lib/messaging/thread-state";
import { cn } from "@/lib/utils/cn";

import { MessageBubble, OutboxBubble, type MessageActions } from "./message-bubble";

export interface MessageListProps {
  controller: ThreadController;
  snapshot: ThreadSnapshot;
  viewerId: string;
  viewerUsername: string;
  variant: "room" | "direct";
  canPin: boolean;
  canModerate: boolean;
  frozen: boolean;
  supabaseUrl: string;
  actions: MessageActions;
  /** The display name of a person, for "Ana is typing". */
  nameOf: (userId: string) => string | undefined;
  /** A message to scroll to and flash (changes each time it should happen). */
  highlight: { id: string; nonce: number } | null;
  empty: ReactNode;
  className?: string;
}

/**
 * The scrolling list of a chat. It stays pinned to the newest message while the
 * reader is at the bottom (and when they send something), leaves them alone when
 * they have scrolled up to read (offering a "new messages" button instead), keeps
 * its place when older messages are added above, and announces additions to screen
 * readers (role="log").
 */
export function MessageList({ controller, snapshot, viewerId, viewerUsername, variant, canPin, canModerate, frozen, supabaseUrl, actions, nameOf, highlight, empty, className }: MessageListProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const [atBottom, setAtBottom] = useState(true);
  const [seenSeq, setSeenSeq] = useState(0);
  const initialised = useRef(false);
  const anchor = useRef<{ height: number } | null>(null);

  const { messages, outbox, status } = snapshot;
  const newest = newestSeq(messages);
  const firstId = messages[0]?.id ?? null;
  // Anything that changes what is at the very end (a new message, a message sending or failing, someone typing).
  const lastKey = `${messages[messages.length - 1]?.id ?? ""}:${outbox.map((item) => `${item.clientId}${item.status}`).join(",")}:${snapshot.typing.length}`;

  const rows = useMemo(() => {
    return messages.map((message, index) => {
      const previous = messages[index - 1];
      return {
        message,
        showHeader: !continuesGroup(previous, message),
        dayLine: startsNewDay(previous, message) ? dayLabel(message.createdAt) : null,
        unreadHere: snapshot.unreadFromSeq !== null && message.seq === snapshot.unreadFromSeq,
      };
    });
  }, [messages, snapshot.unreadFromSeq]);

  const scrollToBottom = useCallback((smooth = false) => {
    const element = scrollRef.current;
    if (element) element.scrollTo({ top: element.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }, []);

  // First time the messages are there: go to "New messages" if there is one, else the end.
  useLayoutEffect(() => {
    if (status !== "ready" || initialised.current) return;
    initialised.current = true;
    const divider = scrollRef.current?.querySelector("[data-unread-divider]");
    if (divider) divider.scrollIntoView({ block: "start" });
    else scrollToBottom();
  }, [status, scrollToBottom]);

  // Something new at the end: follow it if the reader is already there.
  useEffect(() => {
    if (initialised.current && atBottomRef.current) scrollToBottom();
  }, [lastKey, scrollToBottom]);

  // I sent something: always show it.
  useEffect(() => {
    if (snapshot.scrollToEnd > 0) scrollToBottom(true);
  }, [snapshot.scrollToEnd, scrollToBottom]);

  // Older messages were added above: keep what the reader was looking at in place.
  useLayoutEffect(() => {
    const element = scrollRef.current;
    const saved = anchor.current;
    if (element && saved) {
      element.scrollTop += element.scrollHeight - saved.height;
      anchor.current = null;
    }
  }, [firstId]);

  // A message to show (a link, a quote, a search result).
  useEffect(() => {
    if (!highlight) return;
    document.getElementById(`msg-${highlight.id}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [highlight]);

  const loadOlder = () => {
    const element = scrollRef.current;
    if (element) anchor.current = { height: element.scrollHeight };
    void controller.loadOlder();
  };

  const onScroll = () => {
    const element = scrollRef.current;
    if (!element) return;
    const near = isNearBottom(element.scrollHeight, element.scrollTop, element.clientHeight);
    atBottomRef.current = near;
    if (near !== atBottom) setAtBottom(near);
    if (near && newest > seenSeq) setSeenSeq(newest);
    if (element.scrollTop < 60 && snapshot.hasMore && !snapshot.loadingOlder) loadOlder();
  };

  const unseen = atBottom ? 0 : messages.filter((message) => message.seq > seenSeq && message.sender.id !== viewerId && !message.deletedAt).length;
  const typingNames = snapshot.typing.map((id) => nameOf(id)).filter((name): name is string => Boolean(name));
  const typingText = describeTyping(snapshot.typing.length > typingNames.length ? [...typingNames, ...snapshot.typing.slice(typingNames.length).map(() => "Someone")] : typingNames);

  return (
    <div className={cn("relative flex min-h-0 flex-1 flex-col", className)}>
      <div ref={scrollRef} onScroll={onScroll} role="log" aria-label="Chat messages" aria-busy={status === "loading"} className="sn-chat-scroll min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 py-3" tabIndex={0}>
        {status === "loading" ? (
          <div className="space-y-4 px-2 py-2" aria-hidden="true">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className={cn("flex gap-2.5", index % 2 === 1 && "flex-row-reverse")}>
                <span className="size-8 shrink-0 animate-pulse rounded-full bg-ink/10" />
                <span className={cn("h-12 animate-pulse rounded-2xl bg-ink/10", index % 2 === 1 ? "w-40" : "w-56")} />
              </div>
            ))}
          </div>
        ) : null}

        {status === "ready" && snapshot.hasMore ? (
          <div className="flex justify-center pb-2">
            <button type="button" onClick={loadOlder} disabled={snapshot.loadingOlder} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-ink/5 px-3.5 py-1.5 text-xs font-semibold text-ink-muted hover:bg-ink/10 hover:text-ink disabled:opacity-60">
              {snapshot.loadingOlder ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
              {snapshot.loadingOlder ? "Loading…" : "Load earlier messages"}
            </button>
          </div>
        ) : null}

        {status === "ready" && messages.length === 0 && outbox.length === 0 ? <div className="flex h-full min-h-48 items-center justify-center px-4">{empty}</div> : null}

        {rows.map(({ message, showHeader, dayLine, unreadHere }) => (
          <div key={message.id}>
            {dayLine ? (
              <div className="my-3 flex items-center gap-3 px-2 text-[11px] font-semibold tracking-wide text-ink-faint uppercase" role="separator" aria-label={dayLine}>
                <span className="h-px flex-1 bg-border" />
                {dayLine}
                <span className="h-px flex-1 bg-border" />
              </div>
            ) : null}
            {unreadHere ? (
              <div data-unread-divider className="my-3 flex items-center gap-3 px-2 text-[11px] font-bold tracking-wide text-accent-text uppercase" role="separator" aria-label="New messages">
                <span className="h-px flex-1 bg-accent/50" />
                New messages
                <span className="h-px flex-1 bg-accent/50" />
              </div>
            ) : null}
            <MessageBubble
              message={message}
              viewerId={viewerId}
              viewerUsername={viewerUsername}
              showHeader={showHeader || dayLine !== null || unreadHere}
              variant={variant}
              delivery={variant === "direct" && message.sender.id === viewerId ? deliveryOf(message, snapshot.otherReadSeq) : null}
              canPin={canPin}
              canModerate={canModerate}
              frozen={frozen}
              editing={snapshot.editingId === message.id}
              highlighted={highlight?.id === message.id}
              supabaseUrl={supabaseUrl}
              actions={actions}
            />
          </div>
        ))}

        {outbox.map((item) => (
          <OutboxBubble key={item.clientId} item={item} actions={actions} />
        ))}

        <p className="h-5 px-3 text-xs text-ink-muted" aria-live="polite" role="status">
          {typingText ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-flex gap-0.5" aria-hidden="true">
                <span className="size-1 animate-bounce rounded-full bg-ink-muted [animation-delay:-0.2s]" />
                <span className="size-1 animate-bounce rounded-full bg-ink-muted [animation-delay:-0.1s]" />
                <span className="size-1 animate-bounce rounded-full bg-ink-muted" />
              </span>
              {typingText}…
            </span>
          ) : null}
        </p>
      </div>

      {!atBottom && status === "ready" ? (
        <button
          type="button"
          onClick={() => scrollToBottom(true)}
          className="glass-strong absolute right-4 bottom-3 z-10 inline-flex animate-rise items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-ink shadow-lg"
        >
          <ArrowDown className="size-3.5" aria-hidden="true" />
          {unseen > 0 ? `${unseen} new ${unseen === 1 ? "message" : "messages"}` : "Latest"}
        </button>
      ) : null}
    </div>
  );
}

/** What a chat shows before anyone has said anything. */
export function EmptyChat({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="flex max-w-xs flex-col items-center text-center">
      <span className="flex size-12 items-center justify-center rounded-full border border-border-strong bg-ink/5 text-accent-text" aria-hidden="true">
        <MessageSquareText className="size-5" />
      </span>
      <p className="mt-3 font-display text-xl text-ink">{title}</p>
      <p className="mt-1 text-sm leading-6 text-ink-muted">{hint}</p>
    </div>
  );
}
