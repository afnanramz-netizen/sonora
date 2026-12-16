"use client";

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";

import { useDiscover } from "@/features/live-rooms/hooks/use-discover";
import type { DiscoverParams } from "@/lib/rooms/discover-params";

import { environmentViews, type EnvironmentView, type Viewer } from "../rooms/adapter";
import { createRoomsStore, type RoomsSnapshot, type RoomsStore } from "../rooms/rooms-store";

const RoomsContext = createContext<RoomsStore | null>(null);

/** The rooms people are listening in come first; one page (twelve) is plenty for three environments. */
const PARAMS: DiscoverParams = { query: null, source: null, category: null, tag: null, sort: "listening", page: 1 };
const STALE_ON_RETURN_MS = 60_000;

/**
 * Loads the public room list with the app's existing hook and route (`/api/v1/rooms/discover`), and only for
 * someone who is signed in: the database returns no rooms to anyone else. There is no live feed for rooms you
 * have not joined, so the list is refreshed when you come back to the tab and when you open a room.
 */
function MemberRooms({ store }: { store: RoomsStore }) {
  const { state, reload } = useDiscover(null, PARAMS, PARAMS);
  useEffect(() => {
    store.setData({ phase: state.phase, page: state.page, failure: state.failure }, reload, Date.now());
  }, [store, state, reload]);
  useEffect(() => {
    const returned = () => {
      if (document.visibilityState === "visible") store.refreshIfStale(STALE_ON_RETURN_MS, Date.now());
    };
    document.addEventListener("visibilitychange", returned);
    return () => document.removeEventListener("visibilitychange", returned);
  }, [store]);
  return null;
}

export function UniverseRoomsProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createRoomsStore);
  const viewer = useSyncExternalStore(store.subscribe, () => store.get().viewer, () => "unknown" as Viewer);
  return (
    <RoomsContext.Provider value={store}>
      {viewer === "member" ? <MemberRooms store={store} /> : null}
      {children}
    </RoomsContext.Provider>
  );
}

export function useRoomsStore(): RoomsStore {
  const store = useContext(RoomsContext);
  if (!store) throw new Error("useRoomsStore must be used inside <UniverseRoomsProvider>");
  return store;
}

/** The room list as the universe sees it: who is looking, the three environments and their real rooms. */
export function useUniverseRooms(): { snapshot: RoomsSnapshot; views: EnvironmentView[]; store: RoomsStore } {
  const store = useRoomsStore();
  const snapshot = useSyncExternalStore(store.subscribe, store.get, store.get);
  const views = useMemo(() => environmentViews(snapshot), [snapshot]);
  return { snapshot, views, store };
}
