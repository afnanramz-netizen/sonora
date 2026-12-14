"use client";

import { ChevronDown, MessageSquareText } from "lucide-react";
import { useMemo, useState } from "react";

import { useViewer } from "@/components/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
import { GlassCard } from "@/components/ui/glass-card";
import type { LiveRoomMember } from "@/lib/rooms/types";
import { cn } from "@/lib/utils/cn";

import { useInbox } from "../chat-provider";
import { ChatPanel } from "./chat-panel";
import type { MentionCandidate } from "./composer";

/**
 * A room's chat, on the room page. Chat never touches the music, voice or screen
 * sharing: it has its own channel, and while the card is closed it is not even
 * connected (new messages then show as an unread number on the header).
 */
export function RoomChatCard({
  roomId,
  roomName,
  members,
  canModerate,
  closed,
  jumpTo,
}: {
  roomId: string;
  roomName: string;
  members: readonly LiveRoomMember[];
  canModerate: boolean;
  closed: boolean;
  jumpTo: { id: string; seq: number } | null;
}) {
  const { viewer } = useViewer();
  const { snapshot } = useInbox();
  // Open by default, and always open when someone follows a link to a message.
  const [open, setOpen] = useState(true);
  const unread = snapshot.summary.rooms[roomId] ?? 0;

  const people = useMemo<MentionCandidate[]>(
    () => members.map((member) => ({ id: member.userId, username: member.username, displayName: member.displayName, avatarUrl: member.avatarUrl })),
    [members],
  );

  return (
    <GlassCard as="section" aria-labelledby="room-chat-heading" className="flex flex-col overflow-hidden">
      <h2 id="room-chat-heading" className="m-0">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls="room-chat-body"
          className="flex w-full items-center gap-3 px-5 py-4 text-left"
        >
          <span className="flex size-9 items-center justify-center rounded-full border border-border-strong bg-ink/5 text-accent-text" aria-hidden="true">
            <MessageSquareText className="size-4" />
          </span>
          <span className="font-display text-2xl text-ink">Chat</span>
          {!open && unread > 0 ? (
            <Badge tone="accent">
              {unread > 99 ? "99+" : unread} new<span className="sr-only"> messages</span>
            </Badge>
          ) : null}
          <ChevronDown className={cn("ml-auto size-5 text-ink-muted transition-transform", open && "rotate-180")} aria-hidden="true" />
        </button>
      </h2>
      {open || jumpTo ? (
        <div id="room-chat-body" className={cn("flex h-[34rem] max-h-[75vh] min-h-0 flex-col border-t border-border", !open && "hidden")}>
          <ChatPanel
            scope={{ kind: "room", roomId }}
            people={people}
            viewerUsername={viewer.profile.username}
            variant="room"
            canModerate={canModerate}
            frozenReason={closed ? `${roomName} is closed. You can still read the chat.` : null}
            jumpTo={jumpTo}
            emptyTitle="Start the conversation"
            emptyHint="Say hello, share a song idea or drop a picture. Everyone in the room sees it."
            className="h-full"
          />
        </div>
      ) : null}
    </GlassCard>
  );
}
