"use client";

import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

import { useViewer } from "@/components/providers/auth-provider";
import { useLiveConfig } from "@/features/live-rooms/hooks/live-config";

import { ChatHub } from "./engine/hub";
import { HttpUploadTransport } from "./engine/http-upload";
import { InboxController, IDLE_INBOX, type InboxSnapshot } from "./engine/inbox-controller";
import { SupabaseInboxBackend } from "./engine/supabase-inbox-backend";
import { SupabaseThreadBackend } from "./engine/supabase-thread-backend";
import type { InboxBackend, ThreadBackend, UploadTransport } from "./engine/types";
import type { ThreadScope } from "@/lib/messaging/types";
import { FileLinkCache } from "./file-links";

/** Stand-ins for tests and previews. Production passes none. */
export interface ChatBackends {
  readonly createInbox?: () => InboxBackend;
  readonly createThread?: (scope: ThreadScope) => ThreadBackend;
  readonly transport?: UploadTransport;
  readonly fileLinks?: FileLinkCache;
}

export interface ChatContextValue {
  readonly hub: ChatHub;
  readonly inbox: InboxController;
  readonly transport: UploadTransport;
  readonly fileLinks: FileLinkCache;
  /** Makes the live connection for one chat (a room's or a conversation's). */
  readonly createThreadBackend: (scope: ThreadScope) => ThreadBackend;
  readonly viewerId: string;
  /** For turning a picture path into an address. Empty when accounts are not set up. */
  readonly supabaseUrl: string;
  /** The largest file the server accepts. */
  readonly maxFileBytes: number;
  /** False when this server has no accounts, so chat cannot work at all. */
  readonly configured: boolean;
}

const ChatContext = createContext<ChatContextValue | null>(null);

/**
 * Everything chat shares across the signed-in area: ONE live connection, the inbox
 * (badges, conversation list, notifications) and the upload and file-link helpers.
 * Individual chats (a room's, a conversation's) make their own controller when
 * their panel opens; they use this connection but join only their own channel.
 */
export function ChatProvider({ children, maxFileBytes, backends }: { children: ReactNode; maxFileBytes: number; backends?: ChatBackends }) {
  const config = useLiveConfig();
  const { viewer } = useViewer();
  const viewerId = viewer.profile.id;

  const [value] = useState<ChatContextValue>(() => {
    const hub = new ChatHub(config);
    return {
      hub,
      inbox: new InboxController(backends?.createInbox ?? (() => new SupabaseInboxBackend(hub, viewerId))),
      transport: backends?.transport ?? new HttpUploadTransport({ publishableKey: config?.publishableKey ?? "", hub }),
      fileLinks: backends?.fileLinks ?? new FileLinkCache(),
      createThreadBackend: backends?.createThread ?? ((scope) => new SupabaseThreadBackend(hub, scope, viewerId)),
      viewerId,
      supabaseUrl: config?.supabaseUrl ?? "",
      maxFileBytes,
      configured: config !== null || backends !== undefined,
    };
  });

  useEffect(() => {
    if (!value.configured) return;
    value.inbox.activate();
    return () => {
      value.inbox.dispose();
    };
  }, [value]);

  // Close the shared connection when the signed-in area goes away (sign out, tab closing).
  useEffect(() => () => value.hub.closeNow(), [value]);

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export function useChat(): ChatContextValue {
  const value = useContext(ChatContext);
  if (!value) throw new Error("useChat must be used inside <ChatProvider>.");
  return value;
}

/** The inbox's numbers and lists. Safe to call anywhere in the signed-in area. */
export function useInbox(): { controller: InboxController; snapshot: InboxSnapshot } {
  const { inbox } = useChat();
  const snapshot = useSyncExternalStore(inbox.subscribe, inbox.getSnapshot, () => IDLE_INBOX);
  return { controller: inbox, snapshot };
}
