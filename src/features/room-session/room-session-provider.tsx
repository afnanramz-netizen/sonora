"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { FeatureErrorBoundary } from "@/components/shared/feature-error-boundary";
import { FeatureFailed } from "@/components/shared/feature-failed";
import type { ScreenControllerOverrides } from "@/features/screen/screen-controller";
import type { VoiceControllerOverrides } from "@/features/voice/voice-controller";

import { RoomSessionStore } from "./store";

/**
 * Everything a room needs while it is open (its live channel, the YouTube player, voice, screen
 * sharing) is NOT part of the first download of a page. It is fetched when it is likely to be needed:
 * as soon as the person is on a rooms page, or points at / touches / tabs to a link to a room, and in
 * any case when a room opens. Pages visited without ever going near a room never download it, and
 * opening a room does not wait for it in the usual case (the pointer arrives a moment before the click).
 */
const ActiveRoom = dynamic(() => import("./active-room").then((module) => module.ActiveRoom), { ssr: false });

/** Starts fetching the room part now (a no-op if it is already here; a failure is simply tried again when a room opens). */
const warmUpRoomPart = () => void import("./active-room").catch(() => {});

const ROOM_LINK = 'a[href^="/rooms/"]';
const INTENT_EVENTS = ["pointerover", "touchstart", "focusin"] as const;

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

  // Get the room part ready when it is likely to be needed (see above).
  const pathname = usePathname();
  useEffect(() => {
    if (pathname.startsWith("/rooms")) warmUpRoomPart();
  }, [pathname]);
  useEffect(() => {
    const onIntent = (event: Event) => {
      if (event.target instanceof Element && event.target.closest(ROOM_LINK)) warmUpRoomPart();
    };
    for (const name of INTENT_EVENTS) document.addEventListener(name, onIntent, { passive: true, capture: true });
    return () => {
      for (const name of INTENT_EVENTS) document.removeEventListener(name, onIntent, { capture: true });
    };
  }, []);

  const entry = useSyncExternalStore(store.subscribe, store.getEntry, () => null);

  return (
    <SessionContext.Provider value={store}>
      {children}
      {entry ? (
        // If the room's live part breaks (or its code cannot be fetched), the page and everything else keep working.
        <FeatureErrorBoundary
          key={entry.roomId}
          name="room.session"
          fallback={
            <FeatureFailed
              className="fixed inset-x-4 bottom-28 z-50 mx-auto max-w-md lg:bottom-24"
              title="Live room tools stopped working"
              hint="Music, chat and the page are fine. Reload to bring voice and live updates back."
              onRetry={() => window.location.reload()}
              retryLabel="Reload"
            />
          }
        >
          <ActiveRoom store={store} entry={entry} voiceOverrides={voiceOverrides} screenOverrides={screenOverrides} />
        </FeatureErrorBoundary>
      ) : null}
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
