"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { recordPlay } from "@/features/library/record-play";
import { playbackCommandAction } from "@/features/live-rooms/actions";
import {
  loadYouTubeApi,
  playerStatusFromCode,
  youtubeErrorMessage,
  type YouTubePlayer,
} from "@/features/live-rooms/youtube-api";
import { planFollow, type FollowAction, type PlayerStatus } from "@/lib/music/sources/follow";
import type { RoomCommand } from "@/lib/music/sources/playback-commands";
import { toSyncedState } from "@/lib/rooms/mappers";
import type { LivePlayback } from "@/lib/rooms/types";

import type { RoomVideoActions, RoomVideoState, RoomVideoView } from "./store";

/** After SONORA acts on the player, wait this long before acting again so one change is not applied twice. */
const ACTION_COOLDOWN_MS = 1500;
/** If the room is playing but this player has not started after this long, ask the member to press play. */
const AUTOPLAY_HINT_MS = 4000;
const TICK_MS = 1000;
/** The volume a member starts with in a room. It only affects this browser. */
const DEFAULT_ROOM_VOLUME = 80;

interface Latest {
  playback: LivePlayback | null;
  following: boolean;
  visible: boolean;
  clockReady: boolean;
  canControl: boolean;
  serverNow: () => number;
}

export interface RoomYouTubeInput {
  roomId: string;
  /** False for rooms without a YouTube player: nothing is created. */
  enabled: boolean;
  /** The element YouTube's player is built inside (it lives in the app shell, not in the room page). */
  box: HTMLElement | null;
  playback: LivePlayback | null;
  canControl: boolean;
  clockReady: boolean;
  serverNow: () => number;
  applyPlayback: (playback: LivePlayback) => void;
  refetch: () => Promise<boolean>;
  /** Something covers the player (the shared screen in the browser's full screen): it must not play unseen. */
  suspended?: boolean;
}

/**
 * The member's YouTube player for a room: builds it, makes it follow the room's
 * shared state when asked to, and reports what it is doing. This used to live
 * inside the room page, so leaving the page destroyed it; it now runs in the app
 * shell (ActiveRoom) and the page only shows and steers it.
 *
 * YouTube's rule is that the player must be visible while it plays, so the
 * window that holds it is always on screen (in the page, or floating); the only
 * time this pauses a video for visibility is when the whole browser tab is hidden.
 */
export function useRoomYouTube(input: RoomYouTubeInput): RoomVideoView {
  const { roomId, enabled, box, playback, canControl, clockReady, serverNow, applyPlayback, refetch, suspended = false } = input;

  const playerRef = useRef<YouTubePlayer | null>(null);
  const readyRef = useRef(false);
  const loadedIdRef = useRef<string | null>(null);
  const lastActionAtRef = useRef(0);
  const waitingSinceRef = useRef<number | null>(null);

  const [following, setFollowing] = useState(false);
  const [tabVisible, setTabVisible] = useState(true);
  // Not playing unseen: the browser tab is hidden, or something covers the whole page.
  const visible = tabVisible && !suspended;
  const [playerReady, setPlayerReady] = useState(false);
  const [playerStatus, setPlayerStatus] = useState<PlayerStatus>("unstarted");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [videoError, setVideoError] = useState<{ message: string; videoId: string | null } | null>(null);
  const [needsPress, setNeedsPress] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [volume, setVolume] = useState(DEFAULT_ROOM_VOLUME);
  const [muted, setMuted] = useState(false);
  const [playerLength, setPlayerLength] = useState<{ videoId: string; ms: number } | null>(null);
  /** The id of the video the player has been given. State (not only a ref) because the window shows or hides with it. */
  const [loadedId, setLoadedId] = useState<string | null>(null);

  const latest = useRef<Latest>({ playback, following, visible, clockReady, canControl, serverNow });
  useEffect(() => {
    latest.current = { playback, following, visible, clockReady, canControl, serverNow };
  });

  /* ---- Acting on the member's own player ---- */

  const act = useCallback((action: FollowAction) => {
    const player = playerRef.current;
    if (!player) return;
    switch (action.type) {
      case "load":
        loadedIdRef.current = action.videoId;
        setLoadedId(action.videoId);
        setVideoError(null);
        if (action.autoplay) player.loadVideoById({ videoId: action.videoId, startSeconds: action.startMs / 1000 });
        else player.cueVideoById({ videoId: action.videoId, startSeconds: action.startMs / 1000 });
        break;
      case "play":
        player.playVideo();
        break;
      case "pause":
        player.pauseVideo();
        break;
      case "seek":
        player.seekTo(action.toMs / 1000, true);
        break;
    }
  }, []);

  /** One look at the room and the player; fixes any difference (only when the member follows the host). */
  const tick = useCallback(() => {
    const player = playerRef.current;
    if (!player || !readyRef.current) return;
    const now = Date.now();
    const l = latest.current;

    const status = playerStatusFromCode(player.getPlayerState());
    const running = status === "playing" || status === "buffering";

    // YouTube's rules: no background playback. A hidden browser tab pauses the player, followed or not.
    if (!l.visible) {
      if (running) player.pauseVideo();
      return;
    }
    if (!l.following || !l.playback || !l.clockReady) return;
    if (now - lastActionAtRef.current < ACTION_COOLDOWN_MS) return;

    const duration = player.getDuration();
    const actions = planFollow({
      state: toSyncedState(l.playback, "youtube"),
      serverNowMs: l.serverNow(),
      visible: true,
      player: {
        loadedVideoId: loadedIdRef.current,
        status,
        positionMs: player.getCurrentTime() * 1000,
        durationMs: duration > 0 ? duration * 1000 : undefined,
      },
    });

    if (actions.length > 0) {
      lastActionAtRef.current = now;
      for (const action of actions) act(action);
    }

    // The room is playing but this player will not start: a browser blocked autoplay.
    const shouldBePlaying = l.playback.status === "playing" && l.playback.providerItemId !== null;
    if (shouldBePlaying && !running) {
      waitingSinceRef.current ??= now;
      if (now - waitingSinceRef.current > AUTOPLAY_HINT_MS) setNeedsPress(true);
    } else {
      waitingSinceRef.current = null;
      setNeedsPress((current) => (current ? false : current));
    }
  }, [act]);

  useEffect(() => {
    tick();
  }, [playback, following, visible, clockReady, tick]);
  useEffect(() => {
    const timer = window.setInterval(tick, TICK_MS);
    return () => window.clearInterval(timer);
  }, [tick]);

  /* ---- The YouTube player itself ---- */

  /**
   * The song ran to its end on this player. The room decides what comes next
   * (the same song again, the next one, the top of the queue, or stop) from its
   * repeat mode. It names the song it saw end, so a late or doubled report about
   * a song the room has already left changes nothing.
   */
  const sendAdvance = useCallback(
    async (itemId: string) => {
      const pb = latest.current.playback;
      if (!pb) return;
      const result = await playbackCommandAction({ roomId, expectedRevision: pb.revision, command: { type: "advance", itemId } });
      if (result.ok) applyPlayback(result.data.playback);
      else void refetch(); // someone else got there first: take their state
    },
    [roomId, applyPlayback, refetch],
  );

  useEffect(() => {
    if (!enabled || !box) return;
    let disposed = false;
    const holder = box;
    const mount = document.createElement("div");
    mount.className = "size-full";
    holder.appendChild(mount);

    loadYouTubeApi()
      .then((YT) => {
        if (disposed) return;
        playerRef.current = new YT.Player(mount, {
          width: "100%",
          height: "100%",
          playerVars: {
            playsinline: 1,
            rel: 0,
            origin: window.location.origin,
            enablejsapi: 1,
          },
          events: {
            onReady: () => {
              readyRef.current = true;
              setPlayerReady(true);
            },
            onStateChange: (event) => {
              const status = playerStatusFromCode(event.data);
              setPlayerStatus(status);
              const length = playerRef.current?.getDuration();
              const videoId = loadedIdRef.current;
              if (length && length > 0 && videoId) setPlayerLength({ videoId, ms: length * 1000 });
              if (status === "playing") {
                setNeedsPress(false);
                waitingSinceRef.current = null;
                // For the member's "Recently played" (ignores a resume of the same video).
                if (loadedIdRef.current) recordPlay({ provider: "youtube", providerId: loadedIdRef.current });
              }
              // The host's player reaching the end moves the whole room on.
              const l = latest.current;
              if (
                status === "ended" &&
                l.canControl &&
                l.following &&
                l.playback?.providerItemId &&
                l.playback.queueItemId &&
                l.playback.providerItemId === loadedIdRef.current
              ) {
                void sendAdvance(l.playback.queueItemId);
              }
            },
            onError: (event) => setVideoError({ message: youtubeErrorMessage(event.data), videoId: loadedIdRef.current }),
            onAutoplayBlocked: () => setNeedsPress(true),
          },
        });
      })
      .catch((error: unknown) => {
        if (!disposed) setLoadError(error instanceof Error ? error.message : "YouTube's player could not load.");
      });

    return () => {
      disposed = true;
      readyRef.current = false;
      try {
        playerRef.current?.destroy();
      } catch {
        // the player may already be gone
      }
      playerRef.current = null;
      holder.replaceChildren();
    };
  }, [enabled, box, sendAdvance]);

  /* ---- Only a hidden browser tab pauses the video: the window is always on screen otherwise ---- */

  useEffect(() => {
    const onVisibility = () => setTabVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  /* ---- This member's own volume and mute, applied to this browser's player (never to the room) ---- */

  useEffect(() => {
    const player = playerRef.current;
    if (!player || !playerReady) return;
    player.setVolume(volume);
    if (muted) player.mute();
    else player.unMute();
  }, [volume, muted, playerReady]);

  /* ---- What the member and host can press ---- */

  const watchOnMyOwn = useCallback(
    (videoId: string) => {
      setFollowing(false);
      setNotice(null);
      act({ type: "load", videoId, startMs: 0, autoplay: true });
    },
    [act],
  );

  const send = useCallback(
    async (command: RoomCommand) => {
      const pb = latest.current.playback;
      if (!pb) return;
      setBusy(true);
      setNotice(null);
      const result = await playbackCommandAction({ roomId, expectedRevision: pb.revision, command });
      setBusy(false);
      if (result.ok) {
        applyPlayback(result.data.playback);
        // Pressing a room control is also a choice to have this player do the same.
        setFollowing(true);
      } else {
        setNotice(result.error.message);
        void refetch();
      }
    },
    [roomId, applyPlayback, refetch],
  );

  const setFollowingAndClear = useCallback((next: boolean) => {
    setFollowing(next);
    setNotice(null);
  }, []);

  /** The member closed the video: it stops, stops following, and its window goes away. */
  const close = useCallback(() => {
    try {
      playerRef.current?.stopVideo();
    } catch {
      // the player may be gone already
    }
    loadedIdRef.current = null;
    waitingSinceRef.current = null;
    setLoadedId(null);
    setFollowing(false);
    setVideoError(null);
    setNeedsPress(false);
    setNotice(null);
    setPlayerStatus("unstarted");
  }, []);

  const actions = useMemo<RoomVideoActions>(
    () => ({ setFollowing: setFollowingAndClear, watchOnMyOwn, send, setVolume, setMuted, close }),
    [setFollowingAndClear, watchOnMyOwn, send, close],
  );

  const hasVideo = loadedId !== null && playerStatus !== "ended";

  const state = useMemo<RoomVideoState>(
    () => ({ following, playerReady, playerStatus, loadError, videoError, needsPress, notice, busy, volume, muted, playerLength, hasVideo }),
    [following, playerReady, playerStatus, loadError, videoError, needsPress, notice, busy, volume, muted, playerLength, hasVideo],
  );

  return useMemo(() => ({ state, actions }), [state, actions]);
}
