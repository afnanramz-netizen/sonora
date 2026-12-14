"use client";

import { MessagesSquare } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { messagePath } from "@/lib/messaging/text";
import { cn } from "@/lib/utils/cn";

import { useChat } from "../chat-provider";
import { ChatSearch } from "./chat-search";
import { ConversationList } from "./conversation-list";
import { ConversationThread } from "./conversation-thread";
import { NewMessageModal } from "./new-message-modal";

/**
 * The Messages page: your private conversations on the left, the open one on the
 * right. On a phone only one of the two shows at a time (the list, or the
 * conversation with a back arrow).
 */
export function MessagesView({ conversationId, messageLink }: { conversationId: string | null; messageLink: { id: string; seq: number } | null }) {
  const router = useRouter();
  const chat = useChat();
  const [composing, setComposing] = useState(false);
  const [searching, setSearching] = useState<string | null>(null);

  return (
    <div>
      <PageHeader
        title="Messages"
        description="Private conversations with your friends. Only the two of you can see them."
        className={cn(conversationId && "max-lg:hidden")}
      />

      <div className={cn("glass mt-6 grid min-h-[26rem] overflow-hidden rounded-panel lg:mt-8 lg:h-[calc(100dvh-22rem)] lg:min-h-[30rem] lg:grid-cols-[22rem_minmax(0,1fr)]", conversationId ? "h-[calc(100dvh-19rem)]" : "h-[calc(100dvh-26rem)]")}>
        <section aria-label="Conversations" className={cn("min-h-0 border-border lg:border-r", conversationId && "max-lg:hidden")}>
          {searching !== null ? (
            <div className="flex h-full min-h-0 flex-col">
              <ChatSearch
                scope={{}}
                supabaseUrl={chat.supabaseUrl}
                showWhere
                initialQuery={searching}
                onClose={() => setSearching(null)}
                onOpen={(hit) => {
                  setSearching(null);
                  router.push(messagePath(hit.message));
                }}
              />
            </div>
          ) : (
            <ConversationList activeId={conversationId} onNew={() => setComposing(true)} onSearchMessages={setSearching} />
          )}
        </section>

        <section aria-label="Conversation" className={cn("min-h-0 min-w-0", !conversationId && "max-lg:hidden")}>
          {conversationId ? (
            <ConversationThread key={conversationId} conversationId={conversationId} messageLink={messageLink} />
          ) : (
            <div className="flex h-full items-center justify-center p-6">
              <EmptyState
                className="border-0 bg-transparent"
                icon={<MessagesSquare className="size-6" />}
                title="Pick a conversation"
                description="Choose someone on the left, or start a new message with a friend."
                action={
                  <button type="button" onClick={() => setComposing(true)} className="rounded-full border border-border-strong bg-ink/5 px-4 py-2 text-sm font-semibold text-ink hover:bg-ink/10">
                    New message
                  </button>
                }
              />
            </div>
          )}
        </section>
      </div>

      <NewMessageModal open={composing} onClose={() => setComposing(false)} />
    </div>
  );
}
