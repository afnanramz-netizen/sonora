/**
 * The brain of one chat thread (a room's chat or a private conversation). A plain
 * class so React sees one stable object: screens read its snapshot with
 * useSyncExternalStore and call its methods; nothing here touches React.
 *
 * What it does
 *   * loads the newest page, pages back on request, keeps up with live messages
 *   * sends with an optimistic "Sending" line that turns into the real message,
 *     or into "Not sent" with Retry / Remove (rolled back, never silently lost)
 *   * edits, deletes, reacts and pins, showing the change at once and undoing it
 *     with a notice if the server says no
 *   * tracks read position and "I am looking at this" so unread counts stay right
 *   * announces "is typing" (presence only, never text)
 *   * uploads files: approve, send to Storage with progress, verify, attach
 *
 * It is restartable: React runs effects twice in development and keeps hidden
 * pages mounted, so dispose() and activate() can follow each other any number of
 * times. All timing goes through injectable functions so tests can drive it.
 */
import { describeChatError } from "@/lib/messaging/errors";
import { validateFile } from "@/lib/messaging/files";
import { MESSAGE_MAX_FILES, MESSAGE_MAX_LENGTH, PAGE_SIZE, TYPING_HOLD_MS, VIEWING_INTERVAL_MS } from "@/lib/messaging/limits";
import {
  addOutbox,
  applyPin,
  firstUnreadSeq,
  markOutboxFailed,
  markOutboxSending,
  messageSummary,
  newestSeq,
  removeOutbox,
  replaceReactions,
  toggleReactionLocally,
  upsertMessage,
  type OutboxItem,
} from "@/lib/messaging/thread-state";
import type { ChatMessage, ThreadScope } from "@/lib/messaging/types";
import { reportError } from "@/lib/observability/report";
import type { OutgoingMedia } from "@/lib/messaging/thread-state";

import type { DraftFile, ThreadBackend, ThreadEvents, UploadTransport } from "./types";

export type ThreadStatus = "idle" | "loading" | "ready" | "unavailable" | "error";

export interface ThreadSnapshot {
  readonly status: ThreadStatus;
  readonly error: string | null;
  /** Messages from the server, oldest first. */
  readonly messages: readonly ChatMessage[];
  /** Messages being sent or that failed to send, in the order they were written. */
  readonly outbox: readonly OutboxItem[];
  readonly pinned: readonly ChatMessage[];
  readonly hasMore: boolean;
  readonly loadingOlder: boolean;
  readonly readSeq: number;
  /** How far the other person has read (private chats), else null. */
  readonly otherReadSeq: number | null;
  /** Where the "New messages" line goes: the first message from others that was unread when the chat opened. */
  readonly unreadFromSeq: number | null;
  readonly muted: boolean;
  /** Ids of the other people typing right now. */
  readonly typing: readonly string[];
  readonly replyTo: ChatMessage | null;
  readonly editingId: string | null;
  readonly drafts: readonly DraftFile[];
  /** A short message about something that did not work (react, pin, delete, edit, file). Cleared by dismissNotice(). */
  readonly notice: string | null;
  /** Goes up each time the list should scroll to the newest message (I sent something). */
  readonly scrollToEnd: number;
}

export const IDLE_THREAD: ThreadSnapshot = {
  status: "idle",
  error: null,
  messages: [],
  outbox: [],
  pinned: [],
  hasMore: false,
  loadingOlder: false,
  readSeq: 0,
  otherReadSeq: null,
  unreadFromSeq: null,
  muted: false,
  typing: [],
  replyTo: null,
  editingId: null,
  drafts: [],
  notice: null,
  scrollToEnd: 0,
};

export interface ThreadDeps {
  readonly now: () => number;
  readonly setTimer: (run: () => void, ms: number) => unknown;
  readonly clearTimer: (handle: unknown) => void;
  readonly newId: () => string;
  /** A local preview address for a picture, and the way to free it. Absent where there is no browser. */
  readonly previewOf?: (file: File) => string | null;
  readonly revokePreview?: (url: string) => void;
}

const defaultDeps: ThreadDeps = {
  now: () => Date.now(),
  setTimer: (run, ms) => setTimeout(run, ms),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  newId: () => crypto.randomUUID(),
  previewOf: (file) => (typeof URL !== "undefined" && file.type.startsWith("image/") ? URL.createObjectURL(file) : null),
  revokePreview: (url) => URL.revokeObjectURL(url),
};

export interface SendOutcome {
  readonly ok: boolean;
  /** Why nothing was sent (shown near the composer). */
  readonly reason?: string;
}

const MARK_READ_DELAY_MS = 250;

export class ThreadController {
  private snapshot: ThreadSnapshot = IDLE_THREAD;
  private readonly listeners = new Set<() => void>();
  private backend: ThreadBackend | null = null;
  private active = false;
  /** Bumped by dispose(), so answers that arrive after it are ignored. */
  private epoch = 0;
  private viewing = false;
  private viewingTimer: unknown;
  private markReadTimer: unknown;
  private typingOn = false;
  private typingTimer: unknown;
  private sendChain: Promise<void> = Promise.resolve();
  private readonly aborters = new Map<string, AbortController>();
  private readonly files = new Map<string, File>();
  private readonly maxFileBytes: number;

  constructor(
    private readonly scope: ThreadScope,
    private readonly userId: string,
    private readonly createBackend: () => ThreadBackend,
    private readonly transport: UploadTransport,
    options: { maxFileBytes?: number } = {},
    private readonly deps: ThreadDeps = defaultDeps,
  ) {
    this.maxFileBytes = options.maxFileBytes ?? 25 * 1024 * 1024;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  readonly getSnapshot = (): ThreadSnapshot => this.snapshot;
  readonly getServerSnapshot = (): ThreadSnapshot => IDLE_THREAD;

  private update(patch: Partial<ThreadSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of [...this.listeners]) listener();
  }

  private inScope(message: ChatMessage): boolean {
    return this.scope.kind === "room" ? message.roomId === this.scope.roomId : message.conversationId === this.scope.conversationId;
  }

  // -------------------------------------------------------------------------
  // Starting and stopping
  // -------------------------------------------------------------------------
  /** Opens the chat's live channel and loads the newest messages. Safe to call again after dispose(). */
  activate(): void {
    if (this.active) return;
    this.active = true;
    const epoch = ++this.epoch;
    const backend = this.createBackend();
    this.backend = backend;
    if (this.snapshot.status !== "ready") this.update({ status: "loading", error: null });
    void this.start(backend, epoch);
  }

  private async start(backend: ThreadBackend, epoch: number): Promise<void> {
    try {
      await backend.connect(this.events(epoch));
      if (epoch !== this.epoch) return;
      const [page, pinned] = await Promise.all([
        backend.list(null, PAGE_SIZE),
        this.scope.kind === "room" ? backend.listPinned().catch(() => [] as ChatMessage[]) : Promise.resolve([] as ChatMessage[]),
      ]);
      if (epoch !== this.epoch) return;
      // Live messages may have arrived while the page was loading: keep them.
      const known = new Map(this.snapshot.messages.map((message) => [message.id, message]));
      for (const message of page.messages) known.set(message.id, message);
      const messages = [...known.values()].sort((a, b) => a.seq - b.seq);
      this.update({
        status: "ready",
        error: null,
        messages,
        pinned,
        hasMore: page.hasMore,
        readSeq: page.readSeq,
        otherReadSeq: page.otherReadSeq,
        muted: page.muted,
        unreadFromSeq: firstUnreadSeq(messages, page.readSeq, this.userId),
      });
      if (this.viewing) this.markReadSoon();
    } catch (error) {
      if (epoch !== this.epoch) return;
      const failure = describeChatError(error);
      // Something the person cannot act on: report it (redacted), so it is not only in one person's console.
      if (failure.kind === "other") reportError(error, "chat.thread.open");
      this.update({ status: failure.kind === "not_set_up" ? "unavailable" : "error", error: failure.message });
    }
  }

  /** Try again after a failed start. */
  retryLoad(): void {
    if (!this.active) return;
    this.deactivateBackend();
    this.active = false;
    this.activate();
  }

  /** Leaves the live channel and stops everything running. Pending uploads are cancelled. */
  dispose(): void {
    if (!this.active && !this.backend) return;
    this.active = false;
    this.epoch += 1;
    this.stopTyping();
    this.endViewing();
    this.deps.clearTimer(this.markReadTimer);
    this.markReadTimer = undefined;
    for (const draft of this.snapshot.drafts) this.dropDraft(draft, true);
    this.deactivateBackend();
    this.update({ typing: [], drafts: [], loadingOlder: false });
  }

  private deactivateBackend(): void {
    const backend = this.backend;
    this.backend = null;
    backend?.close();
  }

  // -------------------------------------------------------------------------
  // Live events
  // -------------------------------------------------------------------------
  private events(epoch: number): ThreadEvents {
    const live = () => epoch === this.epoch;
    return {
      onMessage: (message) => {
        if (!live() || !this.inScope(message)) return;
        let outbox = this.snapshot.outbox;
        // My own message arriving by announcement before the reply to my send: drop its "Sending" line.
        if (message.sender.id === this.userId) {
          const match = outbox.find((item) => item.status === "sending" && item.body === message.body);
          if (match) outbox = removeOutbox(outbox, match.clientId);
        }
        this.update({ messages: upsertMessage(this.snapshot.messages, message), outbox });
        if (message.sender.id !== this.userId && this.viewing) this.markReadSoon();
      },
      onEdited: (message) => {
        if (!live() || !this.inScope(message)) return;
        this.update({ messages: upsertMessage(this.snapshot.messages, message), pinned: this.snapshot.pinned.some((m) => m.id === message.id) ? applyPin(this.snapshot.pinned, message) : this.snapshot.pinned });
      },
      onDeleted: (message) => {
        if (!live() || !this.inScope(message)) return;
        const replyTo = this.snapshot.replyTo?.id === message.id ? null : this.snapshot.replyTo;
        this.update({ messages: upsertMessage(this.snapshot.messages, message), pinned: applyPin(this.snapshot.pinned, message), replyTo, editingId: this.snapshot.editingId === message.id ? null : this.snapshot.editingId });
      },
      onReactions: (messageId, reactions) => {
        if (!live()) return;
        this.update({ messages: replaceReactions(this.snapshot.messages, messageId, reactions) });
      },
      onPinned: (message) => {
        if (!live() || !this.inScope(message)) return;
        this.update({ messages: upsertMessage(this.snapshot.messages, message), pinned: applyPin(this.snapshot.pinned, message) });
      },
      onRead: (userId, seq) => {
        if (!live() || userId === this.userId) return;
        if (this.snapshot.otherReadSeq === null || seq > this.snapshot.otherReadSeq) this.update({ otherReadSeq: seq });
      },
      onTyping: (userIds) => {
        if (!live()) return;
        const next = userIds.filter((id) => id !== this.userId);
        const same = next.length === this.snapshot.typing.length && next.every((id, index) => id === this.snapshot.typing[index]);
        if (!same) this.update({ typing: next });
      },
      onReconnected: () => {
        if (!live()) return;
        void this.refreshLatest(epoch);
      },
    };
  }

  /** After a dropped connection: fetch the newest page again so nothing that happened meanwhile is missing. */
  private async refreshLatest(epoch: number): Promise<void> {
    const backend = this.backend;
    if (!backend) return;
    try {
      const [page, pinned] = await Promise.all([
        backend.list(null, PAGE_SIZE),
        this.scope.kind === "room" ? backend.listPinned().catch(() => this.snapshot.pinned as ChatMessage[]) : Promise.resolve([] as ChatMessage[]),
      ]);
      if (epoch !== this.epoch) return;
      // The fresh copy of a message wins (it may have been edited or deleted meanwhile).
      const known = new Map(this.snapshot.messages.map((message) => [message.id, message]));
      for (const message of page.messages) known.set(message.id, message);
      this.update({
        messages: [...known.values()].sort((a, b) => a.seq - b.seq),
        pinned: this.scope.kind === "room" ? [...pinned] : this.snapshot.pinned,
        otherReadSeq: page.otherReadSeq ?? this.snapshot.otherReadSeq,
        muted: page.muted,
      });
      if (this.viewing) this.markReadSoon();
    } catch {
      // The next live event or the next reconnect will try again.
    }
  }

  // -------------------------------------------------------------------------
  // Older messages
  // -------------------------------------------------------------------------
  async loadOlder(): Promise<void> {
    const backend = this.backend;
    const { messages, hasMore, loadingOlder, status } = this.snapshot;
    if (!backend || !hasMore || loadingOlder || status !== "ready" || messages.length === 0) return;
    const epoch = this.epoch;
    this.update({ loadingOlder: true });
    try {
      const page = await backend.list(messages[0]!.seq, PAGE_SIZE);
      if (epoch !== this.epoch) return;
      const known = new Map(page.messages.map((message) => [message.id, message]));
      for (const message of this.snapshot.messages) known.set(message.id, message);
      this.update({ messages: [...known.values()].sort((a, b) => a.seq - b.seq), hasMore: page.hasMore, loadingOlder: false });
    } catch (error) {
      if (epoch !== this.epoch) return;
      this.update({ loadingOlder: false, notice: describeChatError(error).message });
    }
  }

  /**
   * Jumps to an older message (a link, a search result, a quote): loads the page
   * that ends just after it, replacing what is shown. Returns false if it cannot be shown.
   */
  async showAround(seq: number): Promise<boolean> {
    const backend = this.backend;
    if (!backend) return false;
    if (this.snapshot.messages.some((message) => message.seq === seq)) return true;
    const epoch = this.epoch;
    try {
      const page = await backend.list(seq + 1, PAGE_SIZE);
      if (epoch !== this.epoch) return false;
      if (!page.messages.some((message) => message.seq === seq)) return false;
      const known = new Map(this.snapshot.messages.map((message) => [message.id, message]));
      for (const message of page.messages) known.set(message.id, message);
      this.update({ messages: [...known.values()].sort((a, b) => a.seq - b.seq), hasMore: this.snapshot.hasMore || page.hasMore });
      return true;
    } catch {
      return false;
    }
  }

  // -------------------------------------------------------------------------
  // Sending
  // -------------------------------------------------------------------------
  setReplyTo(message: ChatMessage | null): void {
    if (message && (message.deletedAt || !this.inScope(message))) return;
    this.update({ replyTo: message, editingId: message ? null : this.snapshot.editingId });
  }

  /** Writes a message from the composer text and any ready files. */
  send(text: string): SendOutcome {
    if (this.snapshot.status !== "ready") return { ok: false, reason: "The chat is not ready yet." };
    const body = text.trim();
    const drafts = this.snapshot.drafts;
    if (drafts.some((draft) => draft.status === "preparing" || draft.status === "uploading" || draft.status === "verifying")) {
      return { ok: false, reason: "Wait for the files to finish uploading." };
    }
    if (drafts.some((draft) => draft.status === "failed")) {
      return { ok: false, reason: "Remove the file that did not upload, or try it again." };
    }
    const attachments = drafts.flatMap((draft) => (draft.attachment ? [draft.attachment] : []));
    if (body === "" && attachments.length === 0) return { ok: false, reason: "Write something or attach a file first." };
    if (body.length > MESSAGE_MAX_LENGTH) return { ok: false, reason: `That message is too long. The limit is ${MESSAGE_MAX_LENGTH.toLocaleString()} characters.` };

    const replyTo = this.snapshot.replyTo;
    const item: OutboxItem = {
      clientId: this.deps.newId(),
      body,
      replyTo: replyTo ? { id: replyTo.id, senderName: replyTo.sender.displayName, preview: messageSummary(replyTo) } : null,
      attachments,
      createdAt: this.deps.now(),
      status: "sending",
      error: null,
    };
    // The files now belong to the message: forget the drafts without discarding them.
    for (const draft of drafts) this.dropDraft(draft, false);
    this.stopTyping();
    this.update({
      outbox: addOutbox(this.snapshot.outbox, item),
      replyTo: null,
      drafts: [],
      unreadFromSeq: null,
      scrollToEnd: this.snapshot.scrollToEnd + 1,
    });
    this.enqueueDispatch(item);
    return { ok: true };
  }

  /**
   * Sends a sticker or a GIF as a message of its own. Anything typed in the box and any files waiting
   * stay where they are; a reply being written is used (and cleared), like for any message.
   */
  sendMedia(media: OutgoingMedia): SendOutcome {
    if (this.snapshot.status !== "ready") return { ok: false, reason: "The chat is not ready yet." };
    const replyTo = this.snapshot.replyTo;
    const item: OutboxItem = {
      clientId: this.deps.newId(),
      body: "",
      media,
      replyTo: replyTo ? { id: replyTo.id, senderName: replyTo.sender.displayName, preview: messageSummary(replyTo) } : null,
      attachments: [],
      createdAt: this.deps.now(),
      status: "sending",
      error: null,
    };
    this.update({
      outbox: addOutbox(this.snapshot.outbox, item),
      replyTo: null,
      unreadFromSeq: null,
      scrollToEnd: this.snapshot.scrollToEnd + 1,
    });
    this.enqueueDispatch(item);
    return { ok: true };
  }

  private enqueueDispatch(item: OutboxItem): void {
    // One at a time, in the order written, so messages cannot overtake each other.
    this.sendChain = this.sendChain.then(() => this.dispatch(item)).catch(() => {});
  }

  private async dispatch(item: OutboxItem): Promise<void> {
    const backend = this.backend;
    if (!backend) {
      this.update({ outbox: markOutboxFailed(this.snapshot.outbox, item.clientId, "Not sent. You are not connected to this chat.") });
      return;
    }
    const epoch = this.epoch;
    try {
      const message = await backend.send({ body: item.body, replyTo: item.replyTo?.id ?? null, attachmentIds: item.attachments.map((file) => file.id), ...(item.media ? { media: item.media } : {}) });
      if (epoch !== this.epoch) return;
      this.update({
        outbox: removeOutbox(this.snapshot.outbox, item.clientId),
        messages: upsertMessage(this.snapshot.messages, message),
        readSeq: Math.max(this.snapshot.readSeq, message.seq),
      });
    } catch (error) {
      if (epoch !== this.epoch) return;
      const failure = describeChatError(error);
      // A server that has not been updated for stickers and GIFs says "not found" for them only: chat itself works.
      const message = item.media && failure.kind === "not_set_up" ? "Stickers and GIFs are not available yet on this server." : failure.message;
      this.update({ outbox: markOutboxFailed(this.snapshot.outbox, item.clientId, message) });
    }
  }

  /** Send a message that failed, again. */
  retry(clientId: string): void {
    const item = this.snapshot.outbox.find((entry) => entry.clientId === clientId);
    if (!item || item.status !== "failed") return;
    const sending = markOutboxSending(this.snapshot.outbox, clientId);
    this.update({ outbox: sending });
    this.enqueueDispatch(sending.find((entry) => entry.clientId === clientId)!);
  }

  /** Give up on a message that did not send: it disappears and its files are discarded. */
  discardUnsent(clientId: string): void {
    const item = this.snapshot.outbox.find((entry) => entry.clientId === clientId);
    if (!item || item.status !== "failed") return;
    this.update({ outbox: removeOutbox(this.snapshot.outbox, clientId) });
    for (const file of item.attachments) void this.transport.discard(file.id);
  }

  // -------------------------------------------------------------------------
  // Edit, delete, react, pin
  // -------------------------------------------------------------------------
  startEdit(messageId: string): void {
    const message = this.snapshot.messages.find((item) => item.id === messageId);
    // Only the author's own text can be edited: a sticker or a GIF cannot.
    if (!message || message.sender.id !== this.userId || message.deletedAt || message.kind !== "text") return;
    this.update({ editingId: messageId, replyTo: null });
  }

  cancelEdit(): void {
    if (this.snapshot.editingId !== null) this.update({ editingId: null });
  }

  async saveEdit(messageId: string, text: string): Promise<SendOutcome> {
    const backend = this.backend;
    const message = this.snapshot.messages.find((item) => item.id === messageId);
    const body = text.trim();
    if (!backend || !message || message.deletedAt || message.sender.id !== this.userId || message.kind !== "text") return { ok: false, reason: "That message can no longer be edited." };
    if (body === message.body) {
      this.cancelEdit();
      return { ok: true };
    }
    if (body === "" && message.attachments.length === 0) return { ok: false, reason: "A message can't be empty. Delete it instead." };
    if (body.length > MESSAGE_MAX_LENGTH) return { ok: false, reason: `That message is too long. The limit is ${MESSAGE_MAX_LENGTH.toLocaleString()} characters.` };
    const epoch = this.epoch;
    const before = message;
    this.update({ editingId: null, messages: upsertMessage(this.snapshot.messages, { ...message, body, editedAt: new Date(this.deps.now()).toISOString() }) });
    try {
      const saved = await backend.edit(messageId, body);
      if (epoch !== this.epoch) return { ok: true };
      this.update({ messages: upsertMessage(this.snapshot.messages, saved) });
      return { ok: true };
    } catch (error) {
      if (epoch !== this.epoch) return { ok: false };
      const failure = describeChatError(error);
      this.update({ messages: upsertMessage(this.snapshot.messages, before), notice: `Your edit was not saved. ${failure.message}` });
      return { ok: false, reason: failure.message };
    }
  }

  async remove(messageId: string): Promise<void> {
    const backend = this.backend;
    const message = this.snapshot.messages.find((item) => item.id === messageId);
    if (!backend || !message || message.deletedAt) return;
    const epoch = this.epoch;
    const marker: ChatMessage = { ...message, body: "", deletedAt: new Date(this.deps.now()).toISOString(), pinnedAt: null, reactions: [], attachments: [], mentions: [] };
    this.update({
      messages: upsertMessage(this.snapshot.messages, marker),
      pinned: applyPin(this.snapshot.pinned, marker),
      replyTo: this.snapshot.replyTo?.id === messageId ? null : this.snapshot.replyTo,
      editingId: this.snapshot.editingId === messageId ? null : this.snapshot.editingId,
    });
    try {
      await backend.remove(messageId);
    } catch (error) {
      if (epoch !== this.epoch) return;
      this.update({
        messages: upsertMessage(this.snapshot.messages, message),
        pinned: message.pinnedAt ? applyPin(this.snapshot.pinned, message) : this.snapshot.pinned,
        notice: `The message was not deleted. ${describeChatError(error).message}`,
      });
    }
  }

  async react(messageId: string, emoji: string): Promise<void> {
    const backend = this.backend;
    const message = this.snapshot.messages.find((item) => item.id === messageId);
    if (!backend || !message || message.deletedAt) return;
    const epoch = this.epoch;
    const before = message.reactions;
    this.update({ messages: replaceReactions(this.snapshot.messages, messageId, toggleReactionLocally(before, emoji, this.userId)) });
    try {
      const confirmed = await backend.react(messageId, emoji);
      if (epoch !== this.epoch) return;
      this.update({ messages: replaceReactions(this.snapshot.messages, messageId, confirmed) });
    } catch (error) {
      if (epoch !== this.epoch) return;
      this.update({ messages: replaceReactions(this.snapshot.messages, messageId, before), notice: `Your reaction was not saved. ${describeChatError(error).message}` });
    }
  }

  async pin(messageId: string, pinned: boolean): Promise<void> {
    const backend = this.backend;
    if (!backend || this.scope.kind !== "room") return;
    const epoch = this.epoch;
    try {
      const message = await backend.pin(messageId, pinned);
      if (epoch !== this.epoch) return;
      this.update({ messages: upsertMessage(this.snapshot.messages, message), pinned: applyPin(this.snapshot.pinned, message) });
    } catch (error) {
      if (epoch !== this.epoch) return;
      this.update({ notice: describeChatError(error).message });
    }
  }

  async setMuted(muted: boolean): Promise<void> {
    const backend = this.backend;
    if (!backend) return;
    const before = this.snapshot.muted;
    this.update({ muted });
    try {
      await backend.setMuted(muted);
    } catch (error) {
      this.update({ muted: before, notice: describeChatError(error).message });
    }
  }

  dismissNotice(): void {
    if (this.snapshot.notice !== null) this.update({ notice: null });
  }

  // -------------------------------------------------------------------------
  // Reading and presence
  // -------------------------------------------------------------------------
  /**
   * The screen tells the controller whether the person is looking at this chat
   * (panel on screen, tab visible, window focused). While they are, new messages
   * count as read and no notification is raised for them.
   */
  setViewing(viewing: boolean): void {
    if (viewing === this.viewing) return;
    this.viewing = viewing;
    if (viewing) {
      this.markReadSoon();
      this.deps.clearTimer(this.viewingTimer);
      const renew = () => {
        this.viewingTimer = this.deps.setTimer(() => {
          if (!this.viewing) return;
          void this.markReadNow();
          renew();
        }, VIEWING_INTERVAL_MS);
      };
      renew();
    } else {
      this.endViewing();
    }
  }

  private endViewing(): void {
    this.viewing = false;
    this.deps.clearTimer(this.viewingTimer);
    this.viewingTimer = undefined;
    const backend = this.backend;
    if (backend && this.snapshot.status === "ready") void backend.markRead(null, false).catch(() => {});
  }

  private markReadSoon(): void {
    this.deps.clearTimer(this.markReadTimer);
    this.markReadTimer = this.deps.setTimer(() => void this.markReadNow(), MARK_READ_DELAY_MS);
  }

  private async markReadNow(): Promise<void> {
    const backend = this.backend;
    if (!backend || this.snapshot.status !== "ready") return;
    const epoch = this.epoch;
    const seq = newestSeq(this.snapshot.messages);
    try {
      await backend.markRead(seq === 0 ? null : seq, true);
      if (epoch !== this.epoch) return;
      if (seq > this.snapshot.readSeq) this.update({ readSeq: seq });
    } catch {
      // Not being able to save a read position is not worth interrupting anyone for.
    }
  }

  /** Called on every key press in the composer. Sends "typing" once, and "stopped" after a pause. */
  noteTyping(hasText: boolean): void {
    if (!hasText) {
      this.stopTyping();
      return;
    }
    if (!this.typingOn) {
      this.typingOn = true;
      this.backend?.setTyping(true);
    }
    this.deps.clearTimer(this.typingTimer);
    this.typingTimer = this.deps.setTimer(() => this.stopTyping(), TYPING_HOLD_MS);
  }

  stopTyping(): void {
    this.deps.clearTimer(this.typingTimer);
    this.typingTimer = undefined;
    if (!this.typingOn) return;
    this.typingOn = false;
    this.backend?.setTyping(false);
  }

  // -------------------------------------------------------------------------
  // Files
  // -------------------------------------------------------------------------
  /** Starts uploading the chosen files. Each one is checked first, so a wrong one is refused with a reason. */
  addFiles(files: readonly File[]): void {
    if (this.snapshot.status !== "ready") return;
    const room = MESSAGE_MAX_FILES - this.snapshot.drafts.length;
    if (files.length > room) {
      this.update({ notice: `You can attach up to ${MESSAGE_MAX_FILES} files to one message.` });
    }
    for (const file of files.slice(0, Math.max(0, room))) this.startDraft(file);
  }

  private startDraft(file: File): void {
    const id = this.deps.newId();
    const check = validateFile(file.name, file.size, this.maxFileBytes);
    const draft: DraftFile = {
      id,
      name: file.name,
      size: file.size,
      kind: check.ok ? check.kind : null,
      status: check.ok ? "preparing" : "failed",
      progress: 0,
      error: check.ok ? null : check.message,
      attachment: null,
      previewUrl: check.ok ? (this.deps.previewOf?.(file) ?? null) : null,
    };
    this.update({ drafts: [...this.snapshot.drafts, draft] });
    if (!check.ok) return;
    this.files.set(id, file);
    void this.runUpload(id);
  }

  private patchDraft(id: string, patch: Partial<DraftFile>): void {
    this.update({ drafts: this.snapshot.drafts.map((draft) => (draft.id === id ? { ...draft, ...patch } : draft)) });
  }

  private async runUpload(id: string): Promise<void> {
    const file = this.files.get(id);
    if (!file) return;
    const epoch = this.epoch;
    const aborter = new AbortController();
    this.aborters.set(id, aborter);
    const stillThere = () => epoch === this.epoch && this.snapshot.drafts.some((draft) => draft.id === id);
    let ticketId: string | null = null;
    try {
      this.patchDraft(id, { status: "preparing", progress: 0, error: null });
      const ticket = await this.transport.prepare(this.scope, { name: file.name, size: file.size });
      ticketId = ticket.attachmentId;
      if (!stillThere()) {
        void this.transport.discard(ticket.attachmentId);
        return;
      }
      this.patchDraft(id, { status: "uploading", progress: 0 });
      await this.transport.put(ticket, file, (fraction) => {
        if (stillThere()) this.patchDraft(id, { progress: Math.max(0, Math.min(1, fraction)) });
      }, aborter.signal);
      if (!stillThere()) {
        void this.transport.discard(ticket.attachmentId);
        return;
      }
      this.patchDraft(id, { status: "verifying", progress: 1 });
      const attachment = await this.transport.complete(ticket.attachmentId);
      if (!stillThere()) {
        void this.transport.discard(ticket.attachmentId);
        return;
      }
      this.patchDraft(id, { status: "ready", attachment, progress: 1 });
    } catch (error) {
      if (!stillThere()) {
        if (ticketId) void this.transport.discard(ticketId);
        return;
      }
      if (isAbort(error)) return; // cancelled by the person: the draft is already gone
      if (ticketId) void this.transport.discard(ticketId);
      this.patchDraft(id, { status: "failed", error: describeChatError(error).message });
    } finally {
      this.aborters.delete(id);
    }
  }

  /** Cancel an upload in progress, or remove a file that is ready or failed. */
  removeDraft(id: string): void {
    const draft = this.snapshot.drafts.find((item) => item.id === id);
    if (!draft) return;
    this.dropDraft(draft, true);
    this.update({ drafts: this.snapshot.drafts.filter((item) => item.id !== id) });
  }

  /** Try a failed file again. */
  retryDraft(id: string): void {
    const draft = this.snapshot.drafts.find((item) => item.id === id);
    if (!draft || draft.status !== "failed" || !this.files.has(id)) return;
    this.patchDraft(id, { status: "preparing", error: null, progress: 0 });
    void this.runUpload(id);
  }

  /** Forget a draft: stop its upload, free its preview, and (when asked) discard its server-side record. */
  private dropDraft(draft: DraftFile, discard: boolean): void {
    this.aborters.get(draft.id)?.abort();
    this.aborters.delete(draft.id);
    this.files.delete(draft.id);
    if (draft.previewUrl) this.deps.revokePreview?.(draft.previewUrl);
    if (discard && draft.attachment) void this.transport.discard(draft.attachment.id);
  }
}

function isAbort(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { name?: unknown }).name === "AbortError";
}

