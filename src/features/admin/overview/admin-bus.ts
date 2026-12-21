"use client";

/**
 * A small notice board shared by the Control Room's frame (the header) and whichever page is open.
 * The header's Refresh button asks, the Overview answers and says what it found (when it last updated, what needs
 * attention), and the header's bell shows that. Nothing here is stored or sent anywhere: it lives in this tab.
 */
import { useSyncExternalStore } from "react";

export interface AdminAlert {
  readonly id: string;
  readonly tone: "warn" | "bad" | "info";
  readonly title: string;
  readonly detail: string;
  readonly href?: string;
}

export interface BusState {
  /** True while the Overview is loading new numbers. */
  readonly refreshing: boolean;
  /** When the Overview last got fresh numbers (an ISO time), or null if it has not. */
  readonly updatedAt: string | null;
  /** Null until a page has worked out what needs attention. */
  readonly alerts: readonly AdminAlert[] | null;
}

const EMPTY: BusState = { refreshing: false, updatedAt: null, alerts: null };
let state: BusState = EMPTY;
const listeners = new Set<() => void>();
let onRefresh: (() => void) | null = null;

const emit = () => {
  for (const listener of [...listeners]) listener();
};

export const adminBus = {
  get: (): BusState => state,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  set(patch: Partial<BusState>): void {
    const next = { ...state, ...patch };
    if (next.refreshing === state.refreshing && next.updatedAt === state.updatedAt && next.alerts === state.alerts) return;
    state = next;
    emit();
  },
  reset(): void {
    state = EMPTY;
    emit();
  },
  /** The page that can refresh itself says so; returns the function that takes it back. */
  handleRefresh(handler: () => void): () => void {
    onRefresh = handler;
    return () => {
      if (onRefresh === handler) onRefresh = null;
    };
  },
  /** True when a page took the request. False means nothing on this page refreshes itself. */
  requestRefresh(): boolean {
    if (!onRefresh) return false;
    onRefresh();
    return true;
  },
};

export function useAdminBus(): BusState {
  return useSyncExternalStore(adminBus.subscribe, adminBus.get, () => EMPTY);
}
