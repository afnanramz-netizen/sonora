"use client";

import { ArrowLeft, MessageSquareOff } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { useViewer } from "@/components/providers/auth-provider";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { RelativeTime } from "@/components/ui/relative-time";
import { avatarPublicUrl, hueFromId } from "@/lib/profiles/profile";
import type { ChatConversation } from "@/lib/messaging/types";

import { useChat, useInbox } from "../chat-provider";
import { ChatPanel } from "./chat-panel";
import type { MentionCandidate } from "./composer";

/** One private conversation: who it is with, whether they are online, and the chat itself. */
export function ConversationThread({ conversationId, messageLink }: { conversationId: string; messageLink: { id: string; seq: number } | null }) {
  const chat = useChat();
  const { viewer } = useViewer();
  const { controller, snapshot } = useInbox();
  const [fetched, setFetched] = useState<ChatConversation | null | undefined>(undefined);
  const ready = snapshot.status === "ready";

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    void controller.getConversation(conversationId).then((row) => {
      if (!cancelled) setFetched(row);
    });
    return () => {
      cancelled = true;
    };
  }, [controller, conversationId, ready]);

  const listed = snapshot.conversations?.find((conversation) => conversation.id === conversationId);
  const row = listed ?? fetched;

  const people = useMemo<MentionCandidate[]>(
    () => (row ? [{ id: viewer.profile.id, username: viewer.profile.username, displayName: viewer.profile.displayName }, { id: row.other.id, username: row.other.username, displayName: row.other.displayName, avatarPath: row.other.avatarPath }] : []),
    [row, viewer.profile.id, viewer.profile.username, viewer.profile.displayName],
  );

  if (snapshot.status === "unavailable") {
    return <EmptyState className="m-6 border-0 bg-transparent" icon={<MessageSquareOff className="size-6" />} title="Messages are not available yet" description="This server has not been set up for private messages yet." />;
  }
  if (row === null) {
    return (
      <EmptyState
        className="m-6 border-0 bg-transparent"
        icon={<MessageSquareOff className="size-6" />}
        title="This conversation is not available"
        description="It may not exist, or it is not one of yours."
        action={
          <Link href="/messages" className="rounded-full border border-border-strong bg-ink/5 px-4 py-2 text-sm font-semibold text-ink hover:bg-ink/10">
            Back to messages
          </Link>
        }
      />
    );
  }
  if (!row) {
    return (
      <div className="flex h-full flex-col" aria-busy="true" aria-label="Opening the conversation">
        <div className="flex items-center gap-3 border-b border-border p-3">
          <span className="size-10 animate-pulse rounded-full bg-ink/10" />
          <span className="h-4 w-32 animate-pulse rounded bg-ink/10" />
        </div>
      </div>
    );
  }

  const other = row.other;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-3 border-b border-border p-3">
        <Link href="/messages" aria-label="Back to all conversations" className="inline-flex size-10 items-center justify-center rounded-full text-ink-muted hover:bg-ink/10 hover:text-ink lg:hidden">
          <ArrowLeft className="size-5" aria-hidden="true" />
        </Link>
        <Avatar name={other.displayName} hue={hueFromId(other.id)} src={avatarPublicUrl(chat.supabaseUrl, other.avatarPath)} size="md" status={row.online ? "online" : undefined} />
        <div className="min-w-0">
          <h2 className="truncate text-base font-bold text-ink">{other.displayName}</h2>
          <p className="truncate text-xs text-ink-muted">
            {!row.isFriend ? "No longer friends" : row.online ? "Online" : row.lastSeenAt ? <>Last seen <RelativeTime iso={row.lastSeenAt} /></> : "Offline"}
            <span className="text-ink-faint"> · @{other.username}</span>
          </p>
        </div>
      </header>
      <ChatPanel
        scope={{ kind: "conversation", conversationId }}
        people={people}
        viewerUsername={viewer.profile.username}
        variant="direct"
        canModerate={false}
        frozenReason={row.isFriend ? null : `You are no longer friends with ${other.displayName}, so you can't send new messages. You can still read this conversation.`}
        jumpTo={messageLink}
        emptyTitle={`Say hello to ${other.displayName}`}
        emptyHint="Only the two of you can see this conversation."
        className="min-h-0 flex-1"
      />
    </div>
  );
}
