"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { useViewer } from "@/components/providers/auth-provider";
import { getJson } from "@/features/library/api-client";
import { recordPlay } from "@/features/library/record-play";
import { parseTrackKey, trackKey, type TrackRef } from "@/lib/library/track-ref";
import type { ResolvedTrack } from "@/lib/music/library/types";
import {
  DEFAULT_VOLUME,
  effectiveVolume,
  INITIAL_PLAYBACK,
  playbackReducer,
  type PlaybackStatus,
  type PlayerError,
} from "@/lib/music/player/playback";
import {
  currentEntry,
  EMPTY_QUEUE,
  historyEntries,
  nextIndex,
  previousIndex,
  queueReducer,
  RESTART_AFTER_SEC,
  upcomingEntries,
  upcomingRoom,
  nextRepeatMode,
  type QueueEntry,
  type QueueState,
  type RepeatMode,
  type TrackInput,
} from "@/lib/music/player/queue";
import { parseQueue, queueStorageKey, serializeQueue } from "@/lib/music/player/queue-storage";

import { createSpotifyEngine, createTokenSource, type SpotifyEngine } from "./engines/spotify-engine";
import type { EngineEvents, PlaybackEngine } from "./engines/types";
import { useOptionalRoomSessionStore } from "@/features/room-session/room-session-provider";

import { createYouTubeEngine } from "./engines/youtube-engine";

const VOLUME_KEY = "sonora:player:volume:v1";
/** How many songs after the current one get their details read ahead of time. */
const DETAILS_AHEAD = 10;
const RESOLVE_BATCH = 20;

export interface SonoraPlayerApi {
  readonly queue: QueueState;
  readonly current: QueueEntry | null;
  readonly upcoming: readonly QueueEntry[];
  readonly history: readonly QueueEntry[];
  readonly status: PlaybackStatus;
  readonly error: PlayerError | null;
  readonly volume: number;
  readonly muted: boolean;
  /** The player is paused for good on pages that have their own player (listening rooms). */
  readonly suspended: boolean;
  /** YouTube's video window is open (it must be visible, full size and uncovered while it plays). */
  readonly videoVisible: boolean;
  /** Whether there is a song after this one to go to. */
  readonly canNext: boolean;
  readonly canPrevious: boolean;
  readonly detailsFor: (ref: TrackRef) => ResolvedTrack | undefined;
  /** Reads details for songs the screen is about to show (queue rows ask for their own). */
  readonly ensureDetails: (refs: readonly TrackRef[]) => void;
  /** The song that is playing (or paused) right now, for buttons on song rows. */
  readonly nowPlaying: TrackRef | null;

  readonly playNow: (track: TrackInput) => void;
  readonly playAll: (tracks: readonly TrackInput[], startIndex?: number) => void;
  readonly playNext: (tracks: readonly TrackInput[]) => void;
  readonly enqueue: (tracks: readonly TrackInput[]) => void;
  readonly togglePlay: () => void;
  readonly next: () => void;
  readonly previous: () => void;
  readonly jump: (index: number) => void;
  readonly remove: (key: string) => void;
  readonly move: (key: string, toIndex: number) => void;
  readonly clearUpcoming: () => void;
  readonly shuffleUpcoming: () => void;
  readonly cycleRepeat: () => void;
  readonly seek: (seconds: number) => void;
  readonly setVolume: (volume: number) => void;
  readonly toggleMute: () => void;
  readonly closeVideo: () => void;
  readonly close: () => void;
  /** Where the YouTube video window goes (set by the player's dock). */
  readonly registerDock: (element: HTMLElement | null) => void;
}

const PlayerContext = createContext<SonoraPlayerApi | null>(null);
const ProgressContext = createContext<{ positionSec: number; durationSec: number }>({ positionSec: 0, durationSec: 0 });

export function useSonoraPlayer(): SonoraPlayerApi {
  const value = useContext(PlayerContext);
  if (!value) throw new Error("useSonoraPlayer must be used inside <SonoraPlayerProvider>.");
  return value;
}

/** The song's position and length in seconds. Changes twice a second, so only the parts that draw it should read it. */
export function usePlayerProgress(): { positionSec: number; durationSec: number } {
  return useContext(ProgressContext);
}

const toRef = (entry: TrackInput): TrackRef => ({ provider: entry.provider, providerId: entry.providerId });

/**
 * SONORA's own player. It lives in the signed-in layout, so a song keeps playing
 * while the member moves between pages. It holds the member's personal queue and
 * plays each song with that song's own provider (Spotify in their own browser on
 * their own Premium account, YouTube in YouTube's own visible player), and it
 * only reports what the provider really does.
 */
export function SonoraPlayerProvider({ children }: { children: ReactNode }) {
  const { viewer } = useViewer();
  const toast = useToast();
  const pathname = usePathname();
  const suspended = pathname.startsWith("/rooms/");
  // The room the person is in may have a video playing in its own window. Only one thing plays at a time.
  const roomSession = useOptionalRoomSessionStore();

  const [queue, dispatchQueue] = useReducer(queueReducer, EMPTY_QUEUE);
  const [playback, dispatchPlayback] = useReducer(playbackReducer, INITIAL_PLAYBACK);
  const [progress, setProgress] = useState({ positionSec: 0, durationSec: 0 });
  const [details, setDetails] = useState<Readonly<Record<string, ResolvedTrack>>>({});
  const [getToken] = useState(createTokenSource);

  const engines = useRef<{ spotify: SpotifyEngine | null; youtube: PlaybackEngine | null }>({ spotify: null, youtube: null });
  const dock = useRef<HTMLElement | null>(null);
  const activeProvider = useRef<"spotify" | "youtube" | null>(null);
  const recordedToken = useRef(-1);
  const requested = useRef(new Set<string>());
  const pendingKeys = useRef(new Set<string>());
  const flushTimer = useRef<number | null>(null);
  const positionRef = useRef(0);
  const latest = useRef({ queue, playback, suspended });
  useEffect(() => {
    latest.current = { queue, playback, suspended };
  });

  // ---------------------------------------------------------------- saved queue and volume (this browser, this member)

  useEffect(() => {
    let saved: QueueState | null = null;
    let volume: number | null = null;
    let muted: boolean | null = null;
    try {
      saved = parseQueue(window.localStorage.getItem(queueStorageKey(viewer.id)));
      const raw = JSON.parse(window.localStorage.getItem(VOLUME_KEY) ?? "null") as { v?: unknown; m?: unknown } | null;
      if (raw && typeof raw.v === "number") volume = raw.v;
      if (raw && typeof raw.m === "boolean") muted = raw.m;
    } catch {
      // private browsing or damaged storage: start fresh
    }
    if (saved) dispatchQueue({ type: "hydrate", state: saved });
    dispatchPlayback({ type: "hydrated", volume, muted });
  }, [viewer.id]);

  useEffect(() => {
    if (!playback.hydrated) return;
    try {
      window.localStorage.setItem(queueStorageKey(viewer.id), serializeQueue(queue));
    } catch {
      // storage full or blocked: the queue just will not survive a reload
    }
  }, [queue, playback.hydrated, viewer.id]);

  useEffect(() => {
    if (!playback.hydrated) return;
    try {
      window.localStorage.setItem(VOLUME_KEY, JSON.stringify({ v: playback.volume, m: playback.muted }));
    } catch {
      // ignore
    }
  }, [playback.volume, playback.muted, playback.hydrated]);

  // ---------------------------------------------------------------- engines

  const makeEvents = useCallback(
    (provider: "spotify" | "youtube"): EngineEvents => ({
      status: (status) => {
        // News from a provider that is not the current song's (a stopped one) is not ours to show.
        if (activeProvider.current !== provider) return;
        if (status === "ended") {
          const state = latest.current.queue;
          const target = nextIndex(state, "ended");
          if (target === null) {
            dispatchPlayback({ type: "finished" });
            return;
          }
          dispatchPlayback({ type: "begin" });
          dispatchQueue(target === state.index ? { type: "restart" } : { type: "jump", index: target });
          return;
        }
        dispatchPlayback({ type: "engine", status });
        if (status === "playing") {
          const entry = currentEntry(latest.current.queue);
          if (entry && recordedToken.current !== latest.current.queue.startToken) {
            recordedToken.current = latest.current.queue.startToken;
            recordPlay({ provider: entry.provider, providerId: entry.providerId });
          }
        }
      },
      progress: (positionSec, durationSec) => {
        if (activeProvider.current !== provider) return;
        positionRef.current = positionSec;
        setProgress((previous) =>
          Math.abs(previous.positionSec - positionSec) < 0.2 && previous.durationSec === durationSec ? previous : { positionSec, durationSec },
        );
      },
      error: (error) => {
        if (activeProvider.current !== provider) return;
        dispatchPlayback({ type: "error", error });
      },
    }),
    [],
  );

  const ensureSpotify = useCallback((): SpotifyEngine => {
    let engine = engines.current.spotify;
    if (!engine) {
      engine = createSpotifyEngine(getToken, makeEvents("spotify"));
      engine.setOutput(latest.current.playback.volume, latest.current.playback.muted);
      engines.current.spotify = engine;
    }
    return engine;
  }, [getToken, makeEvents]);

  const destroyYouTube = useCallback(() => {
    engines.current.youtube?.destroy();
    engines.current.youtube = null;
  }, []);

  const destroySpotify = useCallback(() => {
    engines.current.spotify?.destroy();
    engines.current.spotify = null;
  }, []);

  const ensureYouTube = useCallback((): PlaybackEngine | null => {
    if (engines.current.youtube) return engines.current.youtube;
    if (!dock.current) return null;
    const engine = createYouTubeEngine(dock.current, makeEvents("youtube"));
    engine.setOutput(latest.current.playback.volume, latest.current.playback.muted);
    engines.current.youtube = engine;
    return engine;
  }, [makeEvents]);

  /**
   * Wakes Spotify's web player when a Spotify song is about to be played. Called
   * from a click: the browser only allows sound for a player started by a click,
   * so it has to be ready before a Spotify song comes up on its own.
   */
  const warmSpotify = useCallback(
    (tracks: readonly TrackInput[]) => {
      if (tracks.some((track) => track.provider === "spotify")) void ensureSpotify().prepare().catch(() => undefined);
    },
    [ensureSpotify],
  );

  // A new song has been asked for (the start counter went up): play it with its own provider.
  useEffect(() => {
    if (queue.startToken === 0) return;
    const { queue: state, suspended: isSuspended } = latest.current;
    const entry = currentEntry(state);
    if (!entry || isSuspended) return;
    roomSession?.stopVideo("You started a song from your library, and only one thing plays at a time.");
    activeProvider.current = entry.provider;
    positionRef.current = 0;
    setProgress({ positionSec: 0, durationSec: 0 });

    let engine: PlaybackEngine | null;
    if (entry.provider === "youtube") {
      engines.current.spotify?.pause();
      engine = ensureYouTube();
    } else {
      destroyYouTube();
      engine = ensureSpotify();
    }
    if (!engine) {
      dispatchPlayback({ type: "error", error: { kind: "other", message: "The YouTube video window is not ready. Press play again." } });
      return;
    }
    engine.load(entry.providerId).catch((error: unknown) => {
      const known = error as Partial<PlayerError> | null;
      dispatchPlayback({
        type: "error",
        error: known && typeof known.message === "string" ? { kind: known.kind ?? "other", message: known.message } : { kind: "other", message: "That song could not be played." },
      });
    });
  }, [queue.startToken, ensureSpotify, ensureYouTube, destroyYouTube, roomSession]);

  // Volume and mute reach whichever engine exists.
  const heard = effectiveVolume(playback);
  useEffect(() => {
    engines.current.spotify?.setOutput(playback.volume, playback.muted);
    engines.current.youtube?.setOutput(playback.volume, playback.muted);
  }, [playback.volume, playback.muted, heard]);

  // A page with its own player (a listening room) gets the speakers to itself.
  useEffect(() => {
    if (!suspended) return;
    destroyYouTube();
    destroySpotify();
    activeProvider.current = null;
    dispatchPlayback({ type: "stop" });
  }, [suspended, destroyYouTube, destroySpotify]);

  useEffect(
    () => () => {
      engines.current.youtube?.destroy();
      engines.current.spotify?.destroy();
      engines.current = { spotify: null, youtube: null };
    },
    [],
  );

  // ---------------------------------------------------------------- song details (read live, kept in memory only)

  const current = currentEntry(queue);
  const upcoming = upcomingEntries(queue);
  const history = historyEntries(queue);
  const wanted = [current, ...upcoming.slice(0, DETAILS_AHEAD)].filter((entry): entry is QueueEntry => entry !== null);
  const wantedKeys = wanted.map((entry) => trackKey(toRef(entry))).join(",");

  /** Asks Spotify and YouTube (through SONORA) for these songs' details, in batches, once each. */
  const flushDetails = useCallback(async () => {
    flushTimer.current = null;
    const keys = [...pendingKeys.current];
    pendingKeys.current.clear();
    for (let i = 0; i < keys.length; i += RESOLVE_BATCH) {
      const batch = keys.slice(i, i + RESOLVE_BATCH);
      try {
        const data = await getJson<{ results: ResolvedTrack[] }>(`/api/v1/library/resolve?items=${encodeURIComponent(batch.join(","))}`);
        setDetails((existing) => {
          const next = { ...existing };
          for (const result of data.results) next[trackKey(toRef(result))] = result;
          return next;
        });
      } catch {
        // Shown as "details unavailable"; asked for again the next time the song comes up.
        for (const key of batch) requested.current.delete(key);
      }
    }
  }, []);

  const ensureDetails = useCallback(
    (refs: readonly TrackRef[]) => {
      for (const ref of refs) {
        const key = trackKey(ref);
        if (requested.current.has(key)) continue;
        requested.current.add(key);
        pendingKeys.current.add(key);
      }
      if (pendingKeys.current.size > 0 && flushTimer.current === null) {
        flushTimer.current = window.setTimeout(() => void flushDetails(), 40);
      }
    },
    [flushDetails],
  );

  useEffect(() => {
    if (wantedKeys === "") return;
    ensureDetails(wantedKeys.split(",").map((key) => parseTrackKey(key)).filter((ref): ref is TrackRef => ref !== null));
  }, [wantedKeys, ensureDetails]);

  const detailsFor = useCallback((ref: TrackRef) => details[trackKey(ref)], [details]);

  // ---------------------------------------------------------------- actions

  const begin = useCallback(() => dispatchPlayback({ type: "begin" }), []);

  const playNow = useCallback(
    (track: TrackInput) => {
      warmSpotify([track]);
      begin();
      dispatchQueue({ type: "playNow", track });
    },
    [begin, warmSpotify],
  );

  const playAll = useCallback(
    (tracks: readonly TrackInput[], startIndex = 0) => {
      if (tracks.length === 0) return;
      warmSpotify(tracks.slice(Math.max(0, startIndex), startIndex + 3));
      begin();
      dispatchQueue({ type: "playAll", tracks, startIndex });
    },
    [begin, warmSpotify],
  );

  const addTracks = useCallback(
    (type: "playNext" | "enqueue", tracks: readonly TrackInput[]) => {
      if (tracks.length === 0) return;
      const state = latest.current.queue;
      const room = upcomingRoom(state);
      if (room === 0 && state.index >= 0) {
        toast({ title: "Your queue is full", description: "It holds up to 200 songs after the one playing. Remove some first.", tone: "warning" });
        return;
      }
      warmSpotify(tracks);
      dispatchQueue({ type, tracks });
      const added = Math.min(tracks.length, state.index < 0 ? tracks.length : room);
      const noun = added === 1 ? "song" : "songs";
      toast({
        title: type === "playNext" ? `Playing ${added === 1 ? "it" : "them"} next` : `Added ${added} ${noun} to your queue`,
        description: added < tracks.length ? `${tracks.length - added} did not fit: the queue holds 200.` : undefined,
        tone: "success",
      });
    },
    [toast, warmSpotify],
  );
  const playNext = useCallback((tracks: readonly TrackInput[]) => addTracks("playNext", tracks), [addTracks]);
  const enqueue = useCallback((tracks: readonly TrackInput[]) => addTracks("enqueue", tracks), [addTracks]);

  const togglePlay = useCallback(() => {
    const { queue: state, playback: now } = latest.current;
    const entry = currentEntry(state);
    if (!entry) return;
    const engine = entry.provider === "spotify" ? engines.current.spotify : engines.current.youtube;
    if (now.status === "playing" && engine) {
      engine.pause();
      return;
    }
    if (now.status === "paused" && engine) {
      engine.play();
      return;
    }
    // Nothing is loaded yet (just opened, finished, stopped, or failed): start this song.
    warmSpotify([entry]);
    begin();
    dispatchQueue({ type: "restart" });
  }, [begin, warmSpotify]);

  const jump = useCallback(
    (index: number) => {
      const entry = latest.current.queue.entries[index];
      if (!entry) return;
      warmSpotify([entry]);
      begin();
      dispatchQueue({ type: "jump", index });
    },
    [begin, warmSpotify],
  );

  const next = useCallback(() => {
    const state = latest.current.queue;
    const target = nextIndex(state, "skip");
    if (target !== null) jump(target);
  }, [jump]);

  const previous = useCallback(() => {
    const state = latest.current.queue;
    const target = previousIndex(state);
    const entry = currentEntry(state);
    if (!entry) return;
    if (positionRef.current > RESTART_AFTER_SEC || target === null) {
      const engine = entry.provider === "spotify" ? engines.current.spotify : engines.current.youtube;
      if (engine && latest.current.playback.status !== "idle" && latest.current.playback.status !== "error") {
        engine.seek(0);
      } else {
        togglePlay();
      }
      return;
    }
    jump(target);
  }, [jump, togglePlay]);

  const seek = useCallback((seconds: number) => {
    const entry = currentEntry(latest.current.queue);
    if (!entry) return;
    (entry.provider === "spotify" ? engines.current.spotify : engines.current.youtube)?.seek(seconds);
    positionRef.current = seconds;
    setProgress((previous) => ({ ...previous, positionSec: seconds }));
  }, []);

  const closeVideo = useCallback(() => {
    destroyYouTube();
    dispatchPlayback({ type: "closeVideo" });
  }, [destroyYouTube]);

  const close = useCallback(() => {
    destroyYouTube();
    destroySpotify();
    activeProvider.current = null;
    dispatchPlayback({ type: "stop" });
    dispatchQueue({ type: "clearAll" });
    setProgress({ positionSec: 0, durationSec: 0 });
  }, [destroyYouTube, destroySpotify]);

  const videoVisible = !suspended && current?.provider === "youtube" && playback.videoOpen && playback.status !== "idle";
  useEffect(() => {
    // On phones the video window sits where toasts appear: lift them above it (YouTube forbids anything in front of its player).
    document.documentElement.style.setProperty("--player-lift", videoVisible ? "15rem" : "0px");
    return () => {
      document.documentElement.style.removeProperty("--player-lift");
    };
  }, [videoVisible]);

  const value = useMemo<SonoraPlayerApi>(() => {
    const entry = currentEntry(queue);
    return {
      queue,
      current: entry,
      upcoming,
      history,
      status: playback.status,
      error: playback.error,
      volume: playback.volume,
      muted: playback.muted,
      suspended,
      videoVisible,
      canNext: nextIndex(queue, "skip") !== null,
      canPrevious: entry !== null,
      detailsFor,
      ensureDetails,
      nowPlaying: entry ? toRef(entry) : null,
      playNow,
      playAll,
      playNext,
      enqueue,
      togglePlay,
      next,
      previous,
      jump,
      remove: (key) => dispatchQueue({ type: "remove", key }),
      move: (key, toIndex) => dispatchQueue({ type: "move", key, toIndex }),
      clearUpcoming: () => dispatchQueue({ type: "clearUpcoming" }),
      shuffleUpcoming: () => dispatchQueue({ type: "shuffleUpcoming", seed: Date.now() }),
      cycleRepeat: () => dispatchQueue({ type: "setRepeat", repeat: nextRepeatMode(latest.current.queue.repeat) as RepeatMode }),
      seek,
      setVolume: (volume) => dispatchPlayback({ type: "setVolume", volume }),
      toggleMute: () => dispatchPlayback({ type: "toggleMute" }),
      closeVideo,
      close,
      registerDock: (element) => {
        dock.current = element;
      },
    };
  }, [queue, upcoming, history, playback, suspended, videoVisible, detailsFor, ensureDetails, playNow, playAll, playNext, enqueue, togglePlay, next, previous, jump, seek, closeVideo, close]);

  return (
    <PlayerContext.Provider value={value}>
      <ProgressContext.Provider value={progress}>{children}</ProgressContext.Provider>
    </PlayerContext.Provider>
  );
}

export { DEFAULT_VOLUME };
