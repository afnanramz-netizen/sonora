"use client";

import { Bell, BellOff, FolderOpen, Pin, Search, TriangleAlert, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { FeatureErrorBoundary } from "@/components/shared/feature-error-boundary";
import { FeatureFailed } from "@/components/shared/feature-failed";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { reportMessageAction } from "@/features/reports/actions";
import { ReportDialog } from "@/features/reports/components/report-dialog";
import { messagePath } from "@/lib/messaging/text";
import { messageSummary, shorten } from "@/lib/messaging/thread-state";
import type { ChatMessage, SharedFile, ThreadScope } from "@/lib/messaging/types";
import { cn } from "@/lib/utils/cn";

import { useChat } from "../chat-provider";
import { scopeKey, useThread } from "../use-thread";
import { ChatSearch } from "./chat-search";
import { Composer, type MentionCandidate } from "./composer";
import type { MessageActions } from "./message-bubble";
import { EmptyChat, MessageList } from "./message-list";
import { SharedFiles } from "./shared-files";

export interface ChatPanelProps {
  scope: ThreadScope;
  /** Everyone who can be @mentioned (room chats) and named in "is typing". */
  people: readonly MentionCandidate[];
  viewerUsername: string;
  variant: "room" | "direct";
  /** The host or a Moderator: may pin, and may delete other people's messages. */
  canModerate: boolean;
  /** Why nothing can be added right now (a closed room, or no longer friends), or null. */
  frozenReason: string | null;
  /** A message to open (from a link): its id and number. */
  jumpTo: { id: string; seq: number } | null;
  emptyTitle: string;
  emptyHint: string;
  className?: string;
}

/**
 * One chat: the messages, the box to write in, pinned messages, search and shared
 * files. Used for a room's chat and for a private conversation; the parent only
 * decides where it sits and how tall it is. It joins its live channel while mounted.
 */
export function ChatPanel(props: ChatPanelProps) {
  // A different room or conversation is a different chat: start it fresh.
  return (
    <FeatureErrorBoundary
      key={scopeKey(props.scope)}
      name="chat.panel"
      fallback={(retry) => <FeatureFailed title="The chat could not be shown" hint="Try again, or reload the page." onRetry={retry} />}
    >
      <ChatPanelInner {...props} />
    </FeatureErrorBoundary>
  );
}

type View = "chat" | "search" | "files";

function ChatPanelInner({ scope, people, viewerUsername, variant, canModerate, frozenReason, jumpTo, emptyTitle, emptyHint, className }: ChatPanelProps) {
  const chat = useChat();
  const toast = useToast();
  const { controller, snapshot } = useThread(scope);
  const [view, setView] = useState<View>("chat");
  const [deleting, setDeleting] = useState<ChatMessage | null>(null);
  const [reporting, setReporting] = useState<ChatMessage | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [showPins, setShowPins] = useState(false);
  const [highlight, setHighlight] = useState<{ id: string; nonce: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const handledLink = useRef<string | null>(null);
  const [onScreen, setOnScreen] = useState(true);
  const [focused, setFocused] = useState(() => typeof document === "undefined" || (document.visibilityState === "visible" && document.hasFocus()));

  // "Is the person looking at this chat?" Panel on screen, tab visible, window focused.
  useEffect(() => {
    const element = rootRef.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => setOnScreen(entries.some((entry) => entry.isIntersecting)), { threshold: 0.1 });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const update = () => setFocused(document.visibilityState === "visible" && document.hasFocus());
    update();
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  const looking = onScreen && focused && view === "chat";
  useEffect(() => {
    controller.setViewing(looking);
    return () => controller.setViewing(false);
  }, [controller, looking]);

  // Failures of small actions (react, pin, delete, edit) show for a few seconds.
  const notice = snapshot.notice;
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => controller.dismissNotice(), 7000);
    return () => clearTimeout(timer);
  }, [notice, controller]);

  const jumpToSeq = async (seq: number) => {
    setView("chat");
    const found = await controller.showAround(seq);
    const message = found ? controller.getSnapshot().messages.find((item) => item.seq === seq) : undefined;
    if (!message) {
      toast({ title: "That message is not available", description: "It may have been deleted, or be too far back.", tone: "info" });
      return;
    }
    setHighlight({ id: message.id, nonce: Date.now() });
  };

  // Opening a link to a message.
  const ready = snapshot.status === "ready";
  useEffect(() => {
    if (!ready || !jumpTo || handledLink.current === jumpTo.id) return;
    handledLink.current = jumpTo.id;
    void jumpToSeq(jumpTo.seq);
    // jumpToSeq only uses stable things (controller, setters), so it is not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, jumpTo]);

  const actions = useMemo<MessageActions>(
    () => ({
      reply: (message) => controller.setReplyTo(message),
      startEdit: (id) => controller.startEdit(id),
      saveEdit: (id, text) => controller.saveEdit(id, text),
      cancelEdit: () => controller.cancelEdit(),
      askDelete: (message) => setDeleting(message),
      report: (message) => setReporting(message),
      react: (id, emoji) => void controller.react(id, emoji),
      pin: (id, pinned) => void controller.pin(id, pinned),
      copyLink: (message) => {
        const address = new URL(messagePath(message), window.location.origin).toString();
        navigator.clipboard.writeText(address).then(
          () => toast({ title: "Link copied", description: "Anyone in this chat can open it.", tone: "success" }),
          () => toast({ title: "Could not copy the link", description: address, tone: "warning" }),
        );
      },
      jumpTo: (seq) => void jumpToSeq(seq),
      retry: (clientId) => controller.retry(clientId),
      discardUnsent: (clientId) => controller.discardUnsent(clientId),
    }),
    // jumpToSeq is re-made every render but only uses stable things.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [controller, toast],
  );

  const names = useMemo(() => new Map(people.map((person) => [person.id, person.displayName])), [people]);
  const nameOf = (userId: string) => names.get(userId) ?? snapshot.messages.find((message) => message.sender.id === userId)?.sender.displayName;
  const mentionCandidates = variant === "room" ? people.filter((person) => person.id !== chat.viewerId) : [];

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    await controller.remove(deleting.id);
    setDeleteBusy(false);
    setDeleting(null);
  };

  const openFromFile = (file: SharedFile) => void jumpToSeq(file.seq);
  const pinned = snapshot.pinned;

  const toolbarButton = (label: string, active: boolean, onClick: () => void, icon: React.ReactNode) => (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={label}
      title={label}
      className={cn("inline-flex size-9 items-center justify-center rounded-full transition-colors", active ? "bg-accent/20 text-accent-text" : "text-ink-muted hover:bg-ink/10 hover:text-ink")}
    >
      {icon}
    </button>
  );

  return (
    <div ref={rootRef} className={cn("flex min-h-0 flex-col", className)}>
      <div className="flex items-center gap-1 border-b border-border px-2 py-1.5">
        {toolbarButton("Search this chat", view === "search", () => setView(view === "search" ? "chat" : "search"), <Search className="size-4" aria-hidden="true" />)}
        {toolbarButton("Shared files", view === "files", () => setView(view === "files" ? "chat" : "files"), <FolderOpen className="size-4" aria-hidden="true" />)}
        {variant === "room" && pinned.length > 0
          ? toolbarButton(`${pinned.length} pinned ${pinned.length === 1 ? "message" : "messages"}`, showPins, () => {
              setView("chat");
              setShowPins((value) => !value);
            }, <Pin className="size-4" aria-hidden="true" />)
          : null}
        <span className="ml-auto" />
        {ready
          ? toolbarButton(snapshot.muted ? "Turn notifications on for this chat" : "Mute this chat", snapshot.muted, () => void controller.setMuted(!snapshot.muted), snapshot.muted ? <BellOff className="size-4" aria-hidden="true" /> : <Bell className="size-4" aria-hidden="true" />)
          : null}
      </div>

      {notice ? (
        <div role="alert" className="flex items-start gap-2 border-b border-danger/30 bg-danger/10 px-3 py-2 text-xs text-ink">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-danger" aria-hidden="true" />
          <span className="min-w-0 flex-1">{notice}</span>
          <button type="button" onClick={() => controller.dismissNotice()} aria-label="Dismiss" className="inline-flex size-5 items-center justify-center rounded-full hover:bg-ink/10">
            <X className="size-3" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {snapshot.status === "unavailable" ? (
        <div className="flex flex-1 items-center justify-center p-6 text-center">
          <EmptyChat title="Chat is not available yet" hint="This server has not been set up for messages yet. Everything else in the room works as usual." />
        </div>
      ) : snapshot.status === "error" ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p role="alert" className="text-sm text-ink-muted">
            {snapshot.error ?? "The chat could not be loaded."}
          </p>
          <button type="button" onClick={() => controller.retryLoad()} className="rounded-full border border-border-strong bg-ink/5 px-4 py-2 text-sm font-semibold text-ink hover:bg-ink/10">
            Try again
          </button>
        </div>
      ) : view === "search" ? (
        <ChatSearch
          scope={scope.kind === "room" ? { roomId: scope.roomId } : { conversationId: scope.conversationId }}
          supabaseUrl={chat.supabaseUrl}
          onOpen={(hit) => void jumpToSeq(hit.message.seq)}
          onClose={() => setView("chat")}
        />
      ) : view === "files" ? (
        <SharedFiles scope={scope} onOpenMessage={openFromFile} />
      ) : (
        <>
          {showPins && pinned.length > 0 ? (
            <ul className="max-h-40 space-y-0.5 overflow-y-auto border-b border-border bg-ink/[0.04] px-2 py-1.5" aria-label="Pinned messages">
              {pinned.map((message) => (
                <li key={message.id}>
                  <button type="button" onClick={() => void jumpToSeq(message.seq)} className="flex w-full items-start gap-2 rounded-control px-2 py-1.5 text-left hover:bg-ink/10">
                    <Pin className="mt-0.5 size-3.5 shrink-0 text-accent-text" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold text-ink">{message.sender.displayName}</span>
                      <span className="block truncate text-xs text-ink-muted">{shorten(messageSummary(message), 120)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          <MessageList
            controller={controller}
            snapshot={snapshot}
            viewerId={chat.viewerId}
            viewerUsername={viewerUsername}
            variant={variant}
            canPin={canModerate}
            canModerate={canModerate}
            frozen={frozenReason !== null}
            supabaseUrl={chat.supabaseUrl}
            actions={actions}
            nameOf={nameOf}
            highlight={highlight}
            empty={<EmptyChat title={emptyTitle} hint={emptyHint} />}
          />

          <div className="border-t border-border p-2">
            <Composer controller={controller} snapshot={snapshot} candidates={mentionCandidates} disabledReason={frozenReason} supabaseUrl={chat.supabaseUrl} placeholder={variant === "room" ? "Message the room" : "Write a message"} />
          </div>
        </>
      )}

      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title="Delete this message?"
        description={
          deleting && deleting.sender.id !== chat.viewerId
            ? "As a moderator you can remove this message and its files for everyone. This can't be undone."
            : "It will be removed for everyone in this chat, along with its files. This can't be undone."
        }
        confirmLabel="Delete message"
        busyLabel="Deleting…"
        busy={deleteBusy}
        onConfirm={() => void confirmDelete()}
      >
        {deleting ? <p className="line-clamp-3 rounded-control border border-border bg-ink/5 px-3 py-2 text-sm text-ink-muted">{shorten(messageSummary(deleting), 200)}</p> : null}
      </ConfirmDialog>

      <ReportDialog
        open={reporting !== null}
        onClose={() => setReporting(null)}
        subject="message"
        title="Report this message"
        description={reporting ? `From ${reporting.sender.displayName}: "${shorten(messageSummary(reporting), 80)}". A person reads every report. They are not told it was you, and SONORA keeps a copy of what the message said.` : "A person reads every report."}
        thanks="Thank you. A person will read it. You can also block the person from their profile."
        send={({ reason, details }) => (reporting ? reportMessageAction({ messageId: reporting.id, reason, details }) : Promise.resolve({ ok: false as const, error: { code: "not_found" as const, message: "That message is no longer available." } }))}
      />
    </div>
  );
}

