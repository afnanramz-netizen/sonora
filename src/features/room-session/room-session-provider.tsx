"use client";

import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

import { useToast } from "@/components/providers/toast-provider";
import type { ScreenControllerOverrides } from "@/features/screen/screen-controller";
import type { VoiceControllerOverrides } from "@/features/voice/voice-controller";

import { ActiveRoom } from "./active-room";
import { RoomSessionStore } from "./store";

const SessionContext = createContext<RoomSessionStore | null>(null);

/**
 * Keeps the room the person is in going while they move around the signed-in
 * area. It sits above the pages, in the app shell, so it is not thrown away when
 * a page is. It does nothing until a room's page is opened.
 */
export function RoomSessionProvider({ children, voiceOverrides, screenOverrides }: { children: ReactNode; voiceOverrides?: VoiceControllerOverrides; screenOverrides?: ScreenControllerOverrides }) {
  const [store] = useState(() => new RoomSessionStore());
  const toast = useToast();

  useEffect(() => {
    store.setNotifier((title, description) => toast({ title, description, tone: "info" }));
    return () => store.setNotifier(null);
  }, [store, toast]);

  const entry = useSyncExternalStore(store.subscribe, store.getEntry, () => null);

  return (
    <SessionContext.Provider value={store}>
      {children}
      {entry ? <ActiveRoom key={entry.roomId} store={store} entry={entry} voiceOverrides={voiceOverrides} screenOverrides={screenOverrides} /> : null}
    </SessionContext.Provider>
  );
}

export function useRoomSessionStore(): RoomSessionStore {
  const store = useContext(SessionContext);
  if (!store) throw new Error("useRoomSessionStore must be used inside <RoomSessionProvider>.");
  return store;
}

/** For code that also runs outside the signed-in area (it then simply has no room session). */
export function useOptionalRoomSessionStore(): RoomSessionStore | null {
  return useContext(SessionContext);
}
