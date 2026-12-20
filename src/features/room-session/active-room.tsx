"use client";

import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { useLiveConfig } from "@/features/live-rooms/hooks/live-config";
import { useRoomLive } from "@/features/live-rooms/hooks/use-room-live";
import { useServerClock } from "@/features/live-rooms/hooks/use-server-clock";
import { ScreenSharingPill } from "@/features/screen/components/screen-sharing-pill";
import { useScreenToasts } from "@/features/screen/hooks/use-screen-toasts";
import { ScreenController, type ScreenControllerOverrides } from "@/features/screen/screen-controller";
import { VoicePanel } from "@/features/voice/components/voice-panel";
import { VoiceController, type VoiceControllerOverrides } from "@/features/voice/voice-controller";
import { chooseVideoMode, dockSide, floatingVoiceVisible, isRoomPage, nextSlotInView, type DockEdge } from "@/lib/rooms/session-rules";

import { RoomVideoWindow } from "./room-video-window";
import { NO_COVER, type RoomLiveView, type RoomSessionEntry, type RoomSessionStore } from "./store";
import { useMediaQuery } from "./use-media-query";
import { FeatureErrorBoundary } from "@/components/shared/feature-error-boundary";
import { useListeningBeat } from "@/features/insights/use-listening-beat";
import { useRoomYouTube } from "./use-room-youtube";

/** Fine steps, so the on-screen test hears about every change near its two marks. */
const SLOT_THRESHOLDS = Array.from({ length: 21 }, (_, index) => index / 20);
/** The video box counts as on screen only above the bottom bars (the tab bar and the music bar). */
const BOTTOM_BARS_MARGIN = "0px 0px -96px 0px";

/**
 * The part of a room that has to keep running while the person moves around the
 * app, run in the app shell instead of in the room's page:
 *
 * - the live connection to the room (so the room stays current and the YouTube
 *   player keeps following the host),
 * - the member's YouTube player and its window,
 * - the voice controller, and the floating voice controls for other pages.
 *
 * It exists from the moment a room's page is opened until the person leaves the
 * room, is removed from it, switches to another room, or signs out. The page only
 * shows what this publishes to the store and steers it.
 */
export function ActiveRoom({
  store,
  entry,
  voiceOverrides,
  screenOverrides,
}: {
  store: RoomSessionStore;
  entry: RoomSessionEntry;
  /** Stand-ins for tests and previews only. */
  voiceOverrides?: VoiceControllerOverrides;
  screenOverrides?: ScreenControllerOverrides;
}) {
  const { roomId, initial, live: liveConfig, viewerId } = entry;
  const pathname = usePathname();
  const voiceConfig = useLiveConfig();

  /* ---- The room, kept current ---- */
  const live = useRoomLive(initial, liveConfig, viewerId);
  const { snapshot } = live;
  const source = snapshot.room.source;
  const clock = useServerClock(source === "youtube");

  /* ---- Voice ---- */
  const [voice] = useState(() => new VoiceController(voiceConfig, roomId, viewerId, voiceOverrides));
  useEffect(() => {
    voice.activate();
    return () => voice.dispose();
  }, [voice]);
  const voicePhase = useSyncExternalStore(
    voice.subscribe,
    () => voice.getSnapshot().voice.phase,
    () => "idle" as const,
  );

  /* ---- Screen sharing: listens from the start (so the page knows when someone shares), captures nothing until asked ---- */
  const [screen] = useState(() => new ScreenController(voiceConfig, roomId, viewerId, screenOverrides));
  useEffect(() => {
    screen.activate();
    return () => screen.dispose();
  }, [screen]);
  useScreenToasts(screen, snapshot.members);
  const cover = useSyncExternalStore(store.subscribe, store.getCover, () => NO_COVER);

  /* ---- The video box in the room page, and whether it is on screen ---- */
  const slot = useSyncExternalStore(store.subscribe, store.getSlot, () => null);
  const [slotInView, setSlotInView] = useState(false);
  useEffect(() => {
    if (!slot) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const latest = entries[entries.length - 1];
        if (!latest) return;
        setSlotInView((previous) => nextSlotInView(previous, latest.intersectionRatio));
      },
      { threshold: SLOT_THRESHOLDS, rootMargin: BOTTOM_BARS_MARGIN },
    );
    observer.observe(slot);
    return () => observer.disconnect();
  }, [slot]);

  /* ---- The member's YouTube player ---- */
  const [box, setBox] = useState<HTMLElement | null>(null);
  const role = snapshot.viewer.role;
  const closed = snapshot.room.status === "closed";
  const canControl = (role === "host" || role === "co_host" || snapshot.membersCanControl === true) && !closed;
  const video = useRoomYouTube({
    roomId,
    enabled: source === "youtube",
    box,
    playback: snapshot.playback,
    queue: snapshot.queue,
    canControl,
    clockReady: clock.ready,
    serverNow: clock.serverNow,
    applyPlayback: live.applyPlayback,
    refetch: live.refetch,
    // The browser's full screen shows nothing but the shared screen: the video must not play unseen.
    suspended: cover.fullscreen,
  });

  /* ---- Listening time: only while this member's own player is really playing and following the room ---- */
  useListeningBeat({ roomId, enabled: source === "youtube" && !closed, active: video.state.following && video.state.playerStatus === "playing" });

  /* ---- Where things go ---- */
  const onRoomPage = isRoomPage(pathname, roomId);
  const [floatingExpanded, setFloatingExpanded] = useState(false);
  const [dockEdge, setDockEdge] = useState<DockEdge | null>(null);
  const floatingVoice = floatingVoiceVisible({ onRoomPage, voicePhase });
  const compactScreen = useMediaQuery("(max-width: 1023px)");
  // While the shared screen fills the window, the page behind it (and the video box in it) is covered: the video floats above.
  const mode = chooseVideoMode({ slotInView: slot !== null && slotInView && !cover.theatre, hasVideo: video.state.hasVideo });
  const side = dockSide({ floatingVoiceOpen: floatingVoice && floatingExpanded, compactScreen });

  /* ---- Tell the page what is going on ---- */
  const view = useMemo<RoomLiveView>(
    () => ({
      snapshot,
      status: live.status,
      removed: live.removed,
      onlineIds: live.onlineIds,
      refetch: live.refetch,
      applyPlayback: live.applyPlayback,
      clock: { ready: clock.ready, serverNow: clock.serverNow },
    }),
    [snapshot, live.status, live.removed, live.onlineIds, live.refetch, live.applyPlayback, clock.ready, clock.serverNow],
  );
  const publishedVideo = source === "youtube" ? video : null;
  useEffect(() => {
    store.publish({ roomId, view, video: publishedVideo, voice, screen });
  }, [store, roomId, view, publishedVideo, voice, screen]);
  useEffect(() => () => store.unpublish(roomId), [store, roomId]);

  // Removed from the room, or it was deleted: nothing here applies any more.
  useEffect(() => {
    if (live.removed) store.end();
  }, [live.removed, store]);

  return (
    <>
      <FeatureErrorBoundary name="room.screen_pill">
        <ScreenSharingPill controller={screen} />
      </FeatureErrorBoundary>
      {source === "youtube" ? (
        <FeatureErrorBoundary name="room.video">
          <RoomVideoWindow
            mode={mode}
            side={side}
            slot={slot}
            roomId={roomId}
            roomName={snapshot.room.name}
            onClose={video.actions.close}
            boxRef={setBox}
            compactScreen={compactScreen}
            onDockEdge={setDockEdge}
          />
        </FeatureErrorBoundary>
      ) : null}
      {floatingVoice ? (
        <FeatureErrorBoundary name="room.voice_floating">
          <VoicePanel
            controller={voice}
            roomId={roomId}
            roomName={snapshot.room.name}
            viewerId={viewerId}
            members={snapshot.members}
            roomClosed={closed}
            placement="floating"
            expanded={floatingExpanded}
            onExpandedChange={setFloatingExpanded}
            avoid={dockEdge}
          />
        </FeatureErrorBoundary>
      ) : null}
    </>
  );
}
