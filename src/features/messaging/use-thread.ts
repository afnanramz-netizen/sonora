"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import type { ThreadScope } from "@/lib/messaging/types";

import { useChat } from "./chat-provider";
import { IDLE_THREAD, ThreadController, type ThreadSnapshot } from "./engine/thread-controller";

/** A stable name for a scope, for React keys. */
export function scopeKey(scope: ThreadScope): string {
  return scope.kind === "room" ? `room:${scope.roomId}` : `conversation:${scope.conversationId}`;
}

/**
 * One chat thread's controller and state. The controller is made once per mount,
 * so render the component that calls this with key={scopeKey(scope)}: a different
 * room or conversation then gets a fresh one. It joins its live channel while
 * mounted and leaves when unmounted (or when the page is hidden by Next.js, which
 * also runs the effect's clean-up; the controller restarts when it is shown again).
 */
export function useThread(scope: ThreadScope): { controller: ThreadController; snapshot: ThreadSnapshot } {
  const chat = useChat();
  const [controller] = useState(
    () => new ThreadController(scope, chat.viewerId, () => chat.createThreadBackend(scope), chat.transport, { maxFileBytes: chat.maxFileBytes }),
  );
  useEffect(() => {
    controller.activate();
    return () => controller.dispose();
  }, [controller]);
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, () => IDLE_THREAD);
  return { controller, snapshot };
}
