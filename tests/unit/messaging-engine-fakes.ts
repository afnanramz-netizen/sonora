/** Fakes for the chat engine tests: a clock you wind by hand, a thread backend, an inbox backend and an upload transport. */
import type { InboxBackend, InboxEvents, SendInput, ThreadBackend, ThreadEvents, ThreadPage, UploadTicket, UploadTransport } from "@/features/messaging/engine/types";
import type { ThreadDeps } from "@/features/messaging/engine/thread-controller";
import type { InboxDeps } from "@/features/messaging/engine/inbox-controller";
import type { ChatAttachment, ChatConversation, ChatMessage, ChatReaction, ChatSummary, NotificationPreferences, ChatNotification } from "@/lib/messaging/types";
import { DEFAULT_PREFERENCES, EMPTY_SUMMARY } from "@/lib/messaging/types";

import { ME, message, person } from "./messaging-fakes";

export const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export class FakeClock {
  time = 1_000_000;
  private nextHandle = 1;
  private readonly timers = new Map<number, { at: number; run: () => void }>();
  readonly setTimer = (run: () => void, ms: number): unknown => {
    const handle = this.nextHandle++;
    this.timers.set(handle, { at: this.time + ms, run });
    return handle;
  };
  readonly clearTimer = (handle: unknown): void => {
    if (typeof handle === "number") this.timers.delete(handle);
  };
  readonly now = (): number => this.time;
  get pending(): number {
    return this.timers.size;
  }
  /** Moves time forward, running timers that fall due (and any they start) in order. */
  async advance(ms: number): Promise<void> {
    const target = this.time + ms;
    for (;;) {
      const due = [...this.timers.entries()].filter(([, timer]) => timer.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      this.timers.delete(due[0]);
      this.time = due[1].at;
      due[1].run();
      await flush();
    }
    this.time = target;
    await flush();
  }
}

let idCounter = 0;
export function threadDeps(clock: FakeClock): ThreadDeps & { revoked: string[] } {
  const revoked: string[] = [];
  return {
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    newId: () => `local-${++idCounter}`,
    previewOf: (file) => (file.type.startsWith("image/") ? `blob:preview-${file.name}` : null),
    revokePreview: (url) => void revoked.push(url),
    revoked,
  };
}

export interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}
export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export const emptyPage = (overrides: Partial<ThreadPage> = {}): ThreadPage => ({ messages: [], hasMore: false, readSeq: 0, muted: false, otherReadSeq: null, ...overrides });

export class FakeThreadBackend implements ThreadBackend {
  events!: ThreadEvents;
  connects = 0;
  closes = 0;
  connectError: unknown = null;
  pagesByCursor = new Map<number | null, ThreadPage>([[null, emptyPage()]]);
  listError: unknown = null;
  listCalls: (number | null)[] = [];
  pinned: ChatMessage[] = [];
  sends: SendInput[] = [];
  sendImpl: (input: SendInput) => Promise<ChatMessage> = async (input) => message(100 + this.sends.length, { sender: person(ME, "Me"), body: input.body });
  editImpl: (id: string, body: string) => Promise<ChatMessage> = async () => {
    throw new Error("no edit fake");
  };
  removeImpl: (id: string) => Promise<void> = async () => {};
  reactImpl: (id: string, emoji: string) => Promise<ChatReaction[]> = async (_id, emoji) => [{ emoji, userIds: [ME] }];
  pinImpl: (id: string, pinned: boolean) => Promise<ChatMessage> = async () => {
    throw new Error("no pin fake");
  };
  reads: { seq: number | null; viewing: boolean }[] = [];
  readError: unknown = null;
  muted: boolean[] = [];
  mutedError: unknown = null;
  typing: boolean[] = [];

  async connect(events: ThreadEvents) {
    this.connects += 1;
    this.events = events;
    if (this.connectError) throw this.connectError;
  }
  async list(before: number | null): Promise<ThreadPage> {
    this.listCalls.push(before);
    if (this.listError) throw this.listError;
    return this.pagesByCursor.get(before) ?? emptyPage();
  }
  async listPinned() {
    return this.pinned;
  }
  send(input: SendInput) {
    this.sends.push(input);
    return this.sendImpl(input);
  }
  edit(id: string, body: string) {
    return this.editImpl(id, body);
  }
  remove(id: string) {
    return this.removeImpl(id);
  }
  react(id: string, emoji: string) {
    return this.reactImpl(id, emoji);
  }
  pin(id: string, pinned: boolean) {
    return this.pinImpl(id, pinned);
  }
  async markRead(seq: number | null, viewing: boolean) {
    this.reads.push({ seq, viewing });
    if (this.readError) throw this.readError;
  }
  async setMuted(muted: boolean) {
    this.muted.push(muted);
    if (this.mutedError) throw this.mutedError;
  }
  setTyping(typing: boolean) {
    this.typing.push(typing);
  }
  close() {
    this.closes += 1;
  }
}

export class FakeTransport implements UploadTransport {
  prepares: { name: string; size: number }[] = [];
  puts: string[] = [];
  completes: string[] = [];
  discards: string[] = [];
  private counter = 0;
  prepareImpl: (file: { name: string; size: number }) => Promise<UploadTicket> = async (file) => {
    this.counter += 1;
    return { attachmentId: `att-${this.counter}`, path: `room/x/y/${this.counter}.png`, uploadUrl: "https://storage.example/upload?token=t", fileName: file.name, mimeType: "image/png", kind: "image" };
  };
  putImpl: (ticket: UploadTicket, file: File, onProgress: (fraction: number) => void, signal: AbortSignal) => Promise<void> = async (_ticket, _file, onProgress) => {
    onProgress(0.5);
    onProgress(1);
  };
  completeImpl: (id: string) => Promise<ChatAttachment> = async (id) => ({ id, fileName: "photo.png", mimeType: "image/png", sizeBytes: 100 });

  prepare(_scope: unknown, file: { name: string; size: number }) {
    this.prepares.push(file);
    return this.prepareImpl(file);
  }
  async put(ticket: UploadTicket, file: File, onProgress: (fraction: number) => void, signal: AbortSignal) {
    this.puts.push(ticket.attachmentId);
    return this.putImpl(ticket, file, onProgress, signal);
  }
  complete(id: string) {
    this.completes.push(id);
    return this.completeImpl(id);
  }
  async discard(id: string) {
    this.discards.push(id);
  }
}

export class FakeInboxBackend implements InboxBackend {
  events!: InboxEvents;
  connects = 0;
  closes = 0;
  connectError: unknown = null;
  summaryValue: ChatSummary = EMPTY_SUMMARY;
  summaryError: unknown = null;
  summaryCalls = 0;
  conversationsValue: ChatConversation[] = [];
  conversationCalls: (string | null)[] = [];
  conversationValue: ChatConversation | null = null;
  openImpl: (friendId: string) => Promise<string> = async () => "conv-1";
  notificationsValue: { items: ChatNotification[]; hasMore: boolean } = { items: [], hasMore: false };
  notificationCalls = 0;
  markReads: (readonly string[] | null)[] = [];
  markError: unknown = null;
  prefs: NotificationPreferences = DEFAULT_PREFERENCES;
  prefCalls: Partial<NotificationPreferences>[] = [];
  prefError: unknown = null;
  touches = 0;
  touchError: unknown = null;

  async connect(events: InboxEvents) {
    this.connects += 1;
    this.events = events;
    if (this.connectError) throw this.connectError;
  }
  async summary() {
    this.summaryCalls += 1;
    if (this.summaryError) throw this.summaryError;
    return this.summaryValue;
  }
  conversationsImpl: ((search: string | null) => Promise<ChatConversation[]>) | null = null;
  async conversations(search: string | null) {
    this.conversationCalls.push(search);
    return this.conversationsImpl ? this.conversationsImpl(search) : this.conversationsValue;
  }
  async conversation() {
    if (!this.conversationValue) throw new Error("not found");
    return this.conversationValue;
  }
  openConversation(friendId: string) {
    return this.openImpl(friendId);
  }
  async notifications() {
    this.notificationCalls += 1;
    return this.notificationsValue;
  }
  async markNotificationsRead(ids: readonly string[] | null) {
    this.markReads.push(ids);
    if (this.markError) throw this.markError;
  }
  async preferences() {
    return this.prefs;
  }
  async setPreferences(patch: Partial<NotificationPreferences>) {
    this.prefCalls.push(patch);
    if (this.prefError) throw this.prefError;
    this.prefs = { ...this.prefs, ...patch };
    return this.prefs;
  }
  async touchPresence() {
    this.touches += 1;
    if (this.touchError) throw this.touchError;
  }
  async search() {
    return { results: [], hasMore: false };
  }
  async sharedFiles() {
    return { files: [], hasMore: false };
  }
  close() {
    this.closes += 1;
  }
}

export function inboxDeps(clock: FakeClock, state: { visible: boolean } = { visible: true }): InboxDeps & { becomeVisible(): void; state: { visible: boolean } } {
  let callback: (() => void) | null = null;
  return {
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    isVisible: () => state.visible,
    onBecameVisible: (cb) => {
      callback = cb;
      return () => {
        callback = null;
      };
    },
    becomeVisible: () => callback?.(),
    state,
  };
}
