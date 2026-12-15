/**
 * Everything about chat that is not one open thread: the unread numbers behind
 * the badges, the list of private conversations, the notification list and the
 * person's notification choices, plus "I am online" for friends' green dots.
 *
 * It listens on ONE private channel (the person's own inbox), which the database
 * pokes when something new arrives; it then refreshes what is on screen. It never
 * subscribes to conversations or rooms: those open only while their panel is open.
 *
 * Restartable (activate/dispose) and driven through injectable timers, like the
 * thread controller.
 */
import { describeChatError } from "@/lib/messaging/errors";
import { PRESENCE_INTERVAL_MS } from "@/lib/messaging/limits";
import {
  EMPTY_SUMMARY,
  type ChatConversation,
  type ChatNotification,
  type ChatSummary,
  type NotificationPreferences,
  type PreferenceKey,
} from "@/lib/messaging/types";

import type { InboxBackend, InboxEventKind } from "./types";

export type InboxStatus = "idle" | "ready" | "unavailable" | "error";

export interface InboxSnapshot {
  readonly status: InboxStatus;
  readonly summary: ChatSummary;
  /** Null until the list has been asked for. */
  readonly conversations: readonly ChatConversation[] | null;
  readonly conversationSearch: string;
  readonly conversationsLoading: boolean;
  readonly notifications: readonly ChatNotification[] | null;
  readonly notificationsHasMore: boolean;
  readonly notificationsLoading: boolean;
  readonly preferences: NotificationPreferences | null;
  readonly notice: string | null;
}

export const IDLE_INBOX: InboxSnapshot = {
  status: "idle",
  summary: EMPTY_SUMMARY,
  conversations: null,
  conversationSearch: "",
  conversationsLoading: false,
  notifications: null,
  notificationsHasMore: false,
  notificationsLoading: false,
  preferences: null,
  notice: null,
};

export interface InboxDeps {
  readonly setTimer: (run: () => void, ms: number) => unknown;
  readonly clearTimer: (handle: unknown) => void;
  readonly isVisible: () => boolean;
  /** Calls back when the tab becomes visible again. Returns the way to stop listening. */
  readonly onBecameVisible: (callback: () => void) => () => void;
}

const defaultDeps: InboxDeps = {
  setTimer: (run, ms) => setTimeout(run, ms),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  isVisible: () => typeof document === "undefined" || !document.hidden,
  onBecameVisible: (callback) => {
    if (typeof document === "undefined") return () => {};
    const handler = () => {
      if (!document.hidden) callback();
    };
    document.addEventListener("visibilitychange", handler);
    return () => document.removeEventListener("visibilitychange", handler);
  },
};

/** How long to wait before each new try when the first connection fails (then it gives up until the page is reloaded). */
const RETRY_DELAYS_MS: readonly number[] = [2_000, 6_000, 20_000];

/** After a live poke, wait a moment so a burst of messages causes one refresh. */
const REFRESH_DELAY_MS = 300;

export class InboxController {
  private snapshot: InboxSnapshot = IDLE_INBOX;
  private readonly listeners = new Set<() => void>();
  private backend: InboxBackend | null = null;
  private active = false;
  private epoch = 0;
  private refreshTimer: unknown;
  private presenceTimer: unknown;
  private stopVisibility: (() => void) | null = null;
  private unavailable = false;
  private retryTimer: unknown;
  private attempts = 0;

  constructor(
    private readonly createBackend: () => InboxBackend,
    private readonly deps: InboxDeps = defaultDeps,
  ) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  readonly getSnapshot = (): InboxSnapshot => this.snapshot;
  readonly getServerSnapshot = (): InboxSnapshot => IDLE_INBOX;

  private update(patch: Partial<InboxSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of [...this.listeners]) listener();
  }

  // -------------------------------------------------------------------------
  activate(): void {
    if (this.active) return;
    this.active = true;
    this.attempts = 0;
    const epoch = ++this.epoch;
    const backend = this.createBackend();
    this.backend = backend;
    this.stopVisibility = this.deps.onBecameVisible(() => {
      if (!this.active || this.unavailable) return;
      void this.touch();
      this.scheduleRefresh();
    });
    void this.start(backend, epoch);
  }

  private async start(backend: InboxBackend, epoch: number): Promise<void> {
    try {
      await backend.connect({
        onEvent: (kind) => this.onEvent(kind, epoch),
        onReconnected: () => {
          if (epoch === this.epoch) this.scheduleRefresh();
        },
      });
      if (epoch !== this.epoch) return;
      const summary = await backend.summary();
      if (epoch !== this.epoch) return;
      this.update({ status: "ready", summary });
      void this.touch();
      this.schedulePresence(epoch);
      this.attempts = 0;
    } catch (error) {
      if (epoch !== this.epoch) return;
      this.fail(error);
      // A first connection that did not work (a dropped moment, a channel that was slow to open) gets a few more
      // tries, so the badges and lists are not stuck on "could not be loaded" until the page is reloaded.
      if (!this.unavailable) this.scheduleRetry(epoch);
    }
  }

  private scheduleRetry(epoch: number): void {
    const delay = RETRY_DELAYS_MS[this.attempts];
    if (delay === undefined) return;
    this.attempts += 1;
    this.deps.clearTimer(this.retryTimer);
    this.retryTimer = this.deps.setTimer(() => {
      if (epoch !== this.epoch || !this.active) return;
      this.backend?.close();
      const backend = this.createBackend();
      this.backend = backend;
      void this.start(backend, epoch);
    }, delay);
  }

  private fail(error: unknown): void {
    const failure = describeChatError(error);
    if (failure.kind === "not_set_up") {
      // The server has no chat support yet: stop asking, so nothing fails over and over.
      this.unavailable = true;
      this.stopTimers();
      this.update({ status: "unavailable" });
      return;
    }
    if (this.snapshot.status === "idle") this.update({ status: "error" });
  }

  dispose(): void {
    if (!this.active) return;
    this.active = false;
    this.epoch += 1;
    this.stopTimers();
    this.stopVisibility?.();
    this.stopVisibility = null;
    const backend = this.backend;
    this.backend = null;
    backend?.close();
    this.update({ conversationsLoading: false, notificationsLoading: false });
  }

  private stopTimers(): void {
    this.deps.clearTimer(this.refreshTimer);
    this.refreshTimer = undefined;
    this.deps.clearTimer(this.presenceTimer);
    this.presenceTimer = undefined;
    this.deps.clearTimer(this.retryTimer);
    this.retryTimer = undefined;
  }

  // -------------------------------------------------------------------------
  private onEvent(_kind: InboxEventKind, epoch: number): void {
    if (epoch !== this.epoch) return;
    this.scheduleRefresh();
  }

  private scheduleRefresh(): void {
    if (this.unavailable) return;
    this.deps.clearTimer(this.refreshTimer);
    this.refreshTimer = this.deps.setTimer(() => void this.refreshAll(), REFRESH_DELAY_MS);
  }

  /** Re-reads the numbers, and whatever lists are on screen. */
  async refreshAll(): Promise<void> {
    await Promise.all([
      this.refreshSummary(),
      this.snapshot.conversations ? this.loadConversations(this.snapshot.conversationSearch, true) : Promise.resolve(),
      this.snapshot.notifications ? this.loadNotifications(true) : Promise.resolve(),
    ]);
  }

  async refreshSummary(): Promise<void> {
    const backend = this.backend;
    if (!backend || this.unavailable) return;
    const epoch = this.epoch;
    try {
      const summary = await backend.summary();
      if (epoch === this.epoch) this.update({ summary });
    } catch (error) {
      if (epoch === this.epoch) this.fail(error);
    }
  }

  // -------------------------------------------------------------------------
  // Online dots
  // -------------------------------------------------------------------------
  private async touch(): Promise<void> {
    const backend = this.backend;
    if (!backend || this.unavailable || !this.deps.isVisible()) return;
    try {
      await backend.touchPresence();
    } catch (error) {
      this.fail(error);
    }
  }

  private schedulePresence(epoch: number): void {
    this.deps.clearTimer(this.presenceTimer);
    this.presenceTimer = this.deps.setTimer(() => {
      if (epoch !== this.epoch || this.unavailable) return;
      void this.touch();
      this.schedulePresence(epoch);
    }, PRESENCE_INTERVAL_MS);
  }

  // -------------------------------------------------------------------------
  // Conversations
  // -------------------------------------------------------------------------
  /** Loads (or searches) the conversation list. `quiet` keeps the current list on screen while it refreshes. */
  async loadConversations(search: string = this.snapshot.conversationSearch, quiet = false): Promise<void> {
    const backend = this.backend;
    if (!backend || this.unavailable) return;
    const epoch = this.epoch;
    const term = search.trim();
    this.update({ conversationSearch: search, conversationsLoading: !quiet });
    try {
      const conversations = await backend.conversations(term === "" ? null : term);
      // A newer search may have started while this one was running.
      if (epoch !== this.epoch || this.snapshot.conversationSearch !== search) return;
      this.update({ conversations, conversationsLoading: false });
    } catch (error) {
      if (epoch !== this.epoch) return;
      this.update({ conversationsLoading: false });
      this.fail(error);
    }
  }

  /** One conversation's row (for opening a link): from the list if it is there, else from the server. */
  async getConversation(conversationId: string): Promise<ChatConversation | null> {
    const known = this.snapshot.conversations?.find((conversation) => conversation.id === conversationId);
    const backend = this.backend;
    if (!backend) return known ?? null;
    try {
      const fresh = await backend.conversation(conversationId);
      return fresh;
    } catch {
      return known ?? null;
    }
  }

  /** Starts (or finds) the private conversation with a friend. Returns its id, or null with a notice. */
  async openConversation(friendId: string): Promise<string | null> {
    const backend = this.backend;
    if (!backend) {
      this.update({ notice: "Chat is not ready yet. Try again in a moment." });
      return null;
    }
    try {
      return await backend.openConversation(friendId);
    } catch (error) {
      this.update({ notice: describeChatError(error).message });
      return null;
    }
  }

  // -------------------------------------------------------------------------
  // Notifications
  // -------------------------------------------------------------------------
  async loadNotifications(quiet = false): Promise<void> {
    const backend = this.backend;
    if (!backend || this.unavailable) return;
    const epoch = this.epoch;
    if (!quiet) this.update({ notificationsLoading: true });
    try {
      const { items, hasMore } = await backend.notifications();
      if (epoch !== this.epoch) return;
      this.update({ notifications: items, notificationsHasMore: hasMore, notificationsLoading: false });
    } catch (error) {
      if (epoch !== this.epoch) return;
      this.update({ notificationsLoading: false });
      this.fail(error);
    }
  }

  /** Marks some (or all, with null) notifications read: the badge drops at once, and is put back if the server says no. */
  async markRead(ids: readonly string[] | null): Promise<void> {
    const backend = this.backend;
    if (!backend) return;
    const before = this.snapshot;
    const now = new Date().toISOString();
    const targets = ids === null ? null : new Set(ids);
    const notifications = before.notifications?.map((item) => (item.readAt === null && (targets === null || targets.has(item.id)) ? { ...item, readAt: now } : item)) ?? null;
    const newlyRead = before.notifications ? before.notifications.filter((item) => item.readAt === null && (targets === null || targets.has(item.id))).length : (ids?.length ?? 0);
    this.update({
      notifications,
      summary: { ...before.summary, notifications: ids === null ? 0 : Math.max(0, before.summary.notifications - newlyRead) },
    });
    try {
      await backend.markNotificationsRead(ids);
    } catch (error) {
      this.update({ notifications: before.notifications, summary: before.summary, notice: describeChatError(error).message });
    }
  }

  // -------------------------------------------------------------------------
  // Preferences
  // -------------------------------------------------------------------------
  async loadPreferences(): Promise<void> {
    const backend = this.backend;
    if (!backend || this.unavailable) return;
    const epoch = this.epoch;
    try {
      const preferences = await backend.preferences();
      if (epoch === this.epoch) this.update({ preferences });
    } catch (error) {
      if (epoch === this.epoch) this.fail(error);
    }
  }

  async setPreference(key: PreferenceKey, value: boolean): Promise<void> {
    const backend = this.backend;
    const before = this.snapshot.preferences;
    if (!backend || !before) return;
    this.update({ preferences: { ...before, [key]: value } });
    try {
      const saved = await backend.setPreferences({ [key]: value });
      this.update({ preferences: saved });
    } catch (error) {
      this.update({ preferences: before, notice: `That setting was not saved. ${describeChatError(error).message}` });
    }
  }

  dismissNotice(): void {
    if (this.snapshot.notice !== null) this.update({ notice: null });
  }

  // -------------------------------------------------------------------------
  // Passed straight through (the screens keep the results themselves)
  // -------------------------------------------------------------------------
  search(query: string, scope: { roomId?: string; conversationId?: string }, beforeSeq: number | null = null) {
    if (!this.backend) return Promise.reject(new Error("Chat is not ready yet."));
    return this.backend.search(query, scope, beforeSeq);
  }

  sharedFiles(scope: Parameters<InboxBackend["sharedFiles"]>[0], beforeSeq: number | null = null) {
    if (!this.backend) return Promise.reject(new Error("Chat is not ready yet."));
    return this.backend.sharedFiles(scope, beforeSeq);
  }
}
