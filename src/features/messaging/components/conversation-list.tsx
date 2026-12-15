"use client";

import { BellOff, MessageSquarePlus, Search, SearchX } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Avatar } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { RelativeTime } from "@/components/ui/relative-time";
import { shorten } from "@/lib/messaging/thread-state";
import { avatarPublicUrl, hueFromId } from "@/lib/profiles/profile";
import type { ChatConversation } from "@/lib/messaging/types";
import { cn } from "@/lib/utils/cn";

import { useChat, useInbox } from "../chat-provider";

function Row({ conversation, active, viewerId, supabaseUrl }: { conversation: ChatConversation; active: boolean; viewerId: string; supabaseUrl: string }) {
  const last = conversation.lastMessage;
  const preview = last ? (last.deleted ? "Message deleted" : last.preview) : "No messages yet";
  const unread = conversation.unread;
  return (
    <li>
      <Link
        href={`/messages/${conversation.id}`}
        aria-current={active ? "page" : undefined}
        className={cn("flex items-center gap-3 rounded-control px-3 py-2.5 transition-colors", active ? "bg-ink/10" : "hover:bg-ink/5 focus-visible:bg-ink/5")}
      >
        <Avatar name={conversation.other.displayName} hue={hueFromId(conversation.other.id)} src={avatarPublicUrl(supabaseUrl, conversation.other.avatarPath)} size="md" status={conversation.online ? "online" : undefined} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className={cn("truncate text-sm", unread > 0 ? "font-bold text-ink" : "font-semibold text-ink")}>{conversation.other.displayName}</span>
            {conversation.online ? <span className="sr-only">(online)</span> : null}
            {conversation.lastMessageAt ? <RelativeTime iso={conversation.lastMessageAt} className="ml-auto shrink-0 text-[11px] text-ink-faint" /> : null}
          </span>
          <span className="mt-0.5 flex items-center gap-2">
            <span className={cn("truncate text-xs", unread > 0 ? "font-medium text-ink" : "text-ink-muted", last?.deleted && "italic")}>
              {last && last.senderId === viewerId && !last.deleted ? "You: " : ""}
              {shorten(preview, 70)}
            </span>
            {conversation.muted ? <BellOff className="ml-auto size-3 shrink-0 text-ink-faint" aria-label="Muted" /> : null}
            {unread > 0 ? (
              <span className={cn("inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-accent px-1.5 text-[11px] leading-5 font-bold text-accent-ink", !conversation.muted && "ml-auto")}>
                {unread > 99 ? "99+" : unread}
                <span className="sr-only"> unread</span>
              </span>
            ) : null}
          </span>
        </span>
      </Link>
    </li>
  );
}

/** The list of private conversations, newest first, with a search box and "New message". */
export function ConversationList({ activeId, onNew, onSearchMessages }: { activeId: string | null; onNew: () => void; onSearchMessages: (query: string) => void }) {
  const chat = useChat();
  const { controller, snapshot } = useInbox();
  const [query, setQuery] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const ready = snapshot.status === "ready";

  // Load the list once the inbox is connected (and again whenever it was cleared).
  useEffect(() => {
    if (ready) void controller.loadConversations("");
  }, [ready, controller]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const onChange = (value: string) => {
    setQuery(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void controller.loadConversations(value), 250);
  };

  const list = snapshot.conversations;
  const searching = query.trim() !== "";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 p-3">
        <h2 className="font-display text-2xl text-ink">Conversations</h2>
        <button type="button" onClick={onNew} aria-label="New message" title="New message" className="ml-auto inline-flex size-10 items-center justify-center rounded-full bg-[image:var(--btn-bg)] text-[color:var(--btn-ink)] shadow-[var(--btn-shadow)] transition-transform hover:bg-[image:var(--btn-bg-hover)] active:scale-95">
          <MessageSquarePlus className="size-5" aria-hidden="true" />
        </button>
      </div>
      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          if (query.trim().length >= 2) onSearchMessages(query.trim());
        }}
        className="px-3 pb-2"
      >
        <label className="flex h-10 items-center gap-2 rounded-full border border-control-edge bg-ink/5 px-3 focus-within:border-accent">
          <Search className="size-4 shrink-0 text-ink-muted" aria-hidden="true" />
          <span className="sr-only">Search conversations</span>
          <input value={query} onChange={(event) => onChange(event.target.value)} placeholder="Search people" className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-faint" />
        </label>
        {query.trim().length >= 2 ? (
          <button type="submit" className="mt-2 w-full rounded-control px-3 py-1.5 text-left text-xs font-semibold text-accent-text hover:bg-ink/10">
            Search all messages and files for “{query.trim()}”
          </button>
        ) : null}
      </form>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3" aria-live="polite">
        {snapshot.status === "unavailable" ? (
          <p className="px-4 py-10 text-center text-sm leading-6 text-ink-muted">Messages are not available yet on this server.</p>
        ) : snapshot.status === "error" ? (
          <p role="alert" className="px-4 py-10 text-center text-sm leading-6 text-ink-muted">
            Your conversations could not be loaded. Check your connection and reload the page.
          </p>
        ) : list === null || snapshot.conversationsLoading && list === null ? (
          <ul className="space-y-1" aria-label="Loading conversations">
            {[0, 1, 2, 3].map((index) => (
              <li key={index} className="flex gap-3 rounded-control px-3 py-2.5">
                <span className="size-10 shrink-0 animate-pulse rounded-full bg-ink/10" />
                <span className="flex-1 space-y-2 pt-1">
                  <span className="block h-3 w-1/2 animate-pulse rounded bg-ink/10" />
                  <span className="block h-3 w-3/4 animate-pulse rounded bg-ink/10" />
                </span>
              </li>
            ))}
          </ul>
        ) : list.length === 0 ? (
          searching ? (
            <EmptyState className="border-0 bg-transparent py-10" icon={<SearchX className="size-6" />} title="No one found" description={`No conversation matches “${query.trim()}”.`} />
          ) : (
            <EmptyState
              className="border-0 bg-transparent py-10"
              icon={<MessageSquarePlus className="size-6" />}
              title="No messages yet"
              description="Pick a friend and say hello. Your private conversations show up here."
              action={
                <button type="button" onClick={onNew} className="rounded-full border border-border-strong bg-ink/5 px-4 py-2 text-sm font-semibold text-ink hover:bg-ink/10">
                  New message
                </button>
              }
            />
          )
        ) : (
          <ul className="space-y-0.5">
            {list.map((conversation) => (
              <Row key={conversation.id} conversation={conversation} active={conversation.id === activeId} viewerId={chat.viewerId} supabaseUrl={chat.supabaseUrl} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
