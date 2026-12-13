"use client";

import { ExternalLink, Pause, Play, RotateCcw, RotateCw, SkipForward } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { GlassCard } from "@/components/ui/glass-card";
import { Switch } from "@/components/ui/switch";
import { recordPlay } from "@/features/library/record-play";
import { playbackCommandAction } from "@/features/live-rooms/actions";
import {
  loadYouTubeApi,
  playerStatusFromCode,
  youtubeErrorMessage,
  type YouTubePlayer,
} from "@/features/live-rooms/youtube-api";
import { useRoomItemDetails } from "@/features/live-rooms/hooks/use-room-item-details";
import { planFollow, type FollowAction, type PlayerStatus } from "@/lib/music/sources/follow";
import type { RoomCommand } from "@/lib/music/sources/playback-commands";
import { externalItemUrl } from "@/lib/music/sources/queue-input";
import { computePositionMs } from "@/lib/music/sync";
import { toSyncedState } from "@/lib/rooms/mappers";
import type { LiveQueueItem, LivePlayback, LiveRoomMember } from "@/lib/rooms/types";

import { QueuePanel } from "./queue-panel";

/** After SONORA acts on the player, wait this long before acting again so one change is not applied twice. */
const ACTION_COOLDOWN_MS = 1500;
/** If the room is playing but this player has not started after this long, ask the member to press play. */
const AUTOPLAY_HINT_MS = 4000;
const TICK_MS = 1000;
const SKIP_MS = 10_000;

interface Latest {
  playback: LivePlayback | null;
  following: boolean;
  visible: boolean;
  clockReady: boolean;
  canControl: boolean;
  serverNow: () => number;
}

export function YouTubeRoom({
  roomId,
  queue,
  playback,
  viewerId,
  members,
  canControl,
  clockReady,
  serverNow,
  applyPlayback,
  refetch,
}: {
  roomId: string;
  queue: readonly LiveQueueItem[];
  playback: LivePlayback | null;
  viewerId: string;
  members: readonly LiveRoomMember[];
  canControl: boolean;
  clockReady: boolean;
  serverNow: () => number;
  applyPlayback: (playback: LivePlayback) => void;
  refetch: () => Promise<boolean>;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YouTubePlayer | null>(null);
  const readyRef = useRef(false);
  const loadedIdRef = useRef<string | null>(null);
  const lastActionAtRef = useRef(0);
  const waitingSinceRef = useRef<number | null>(null);
  const inViewRef = useRef(true);
  const docVisibleRef = useRef(true);

  const [following, setFollowing] = useState(false);
  const [visible, setVisible] = useState(true);
  const [playerReady, setPlayerReady] = useState(false);
  const [playerStatus, setPlayerStatus] = useState<PlayerStatus>("unstarted");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [videoError, setVideoError] = useState<{ message: string; videoId: string | null } | null>(null);
  const [needsPress, setNeedsPress] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

    // YouTube's rules: no background playback. A hidden player is paused, followed or not.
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

  // Run a check whenever the shared state, the choice to follow, or visibility changes, and every second.
  useEffect(() => {
    tick();
  }, [playback, following, visible, clockReady, tick]);
  useEffect(() => {
    const timer = window.setInterval(tick, TICK_MS);
    return () => window.clearInterval(timer);
  }, [tick]);

  /* ---- The YouTube player itself ---- */

  const sendNext = useCallback(async () => {
    const pb = latest.current.playback;
    if (!pb) return;
    const result = await playbackCommandAction({ roomId, expectedRevision: pb.revision, command: { type: "next" } });
    if (result.ok) applyPlayback(result.data.playback);
    else void refetch(); // someone else got there first: take their state
  }, [roomId, applyPlayback, refetch]);

  useEffect(() => {
    let disposed = false;
    const holder = containerRef.current;
    if (!holder) return;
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
                l.playback.providerItemId === loadedIdRef.current
              ) {
                void sendNext();
              }
            },
            onError: (event) =>
              setVideoError({ message: youtubeErrorMessage(event.data), videoId: loadedIdRef.current }),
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
  }, [sendNext]);

  /* ---- Visibility: YouTube's player must be on screen to play ---- */

  useEffect(() => {
    const holder = containerRef.current;
    if (!holder) return;
    const update = () => {
      const next = inViewRef.current && docVisibleRef.current;
      setVisible(next);
    };
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        inViewRef.current = entry.intersectionRatio >= 0.5;
        update();
      },
      { threshold: [0, 0.5, 1] },
    );
    observer.observe(holder);
    const onVisibility = () => {
      docVisibleRef.current = document.visibilityState === "visible";
      update();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  /* ---- What the member and host can press ---- */

  /** The player must be on screen to play, so bring it into view when a member asks for a video. */
  function showPlayer() {
    containerRef.current?.scrollIntoView({
      block: "center",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  }

  function watchOnMyOwn(item: LiveQueueItem) {
    setFollowing(false);
    setNotice(null);
    showPlayer();
    act({ type: "load", videoId: item.providerItemId, startMs: 0, autoplay: true });
  }

  async function send(command: RoomCommand) {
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
      showPlayer();
    } else {
      setNotice(result.error.message);
      void refetch();
    }
  }

  function skip(deltaMs: number) {
    if (!playback) return;
    const state = toSyncedState(playback, "youtube");
    const duration = playerRef.current?.getDuration();
    const current = computePositionMs(state, serverNow(), duration && duration > 0 ? duration * 1000 : undefined);
    void send({ type: "seek", positionMs: Math.max(0, Math.round(current + deltaMs)) });
  }

  const sharedPlaying = playback?.status === "playing" && playback.providerItemId !== null;
  const hasSharedVideo = playback?.providerItemId != null;
  const current = queue.find((item) => item.id === playback?.queueItemId) ?? null;
  // Titles are read from YouTube each time the room opens and never saved (YouTube's rules).
  const details = useRoomItemDetails("youtube", queue.map((item) => item.providerItemId));
  const titleOf = (item: LiveQueueItem) => item.label ?? details[item.providerItemId]?.track?.title ?? null;

  const playerLabel = loadError
    ? "Unavailable"
    : !playerReady
      ? "Loading player…"
      : playerStatus === "playing"
        ? "Playing"
        : playerStatus === "buffering"
          ? "Buffering"
          : playerStatus === "ended"
            ? "Finished"
            : "Ready";

  return (
    <div className="space-y-6">
      <GlassCard as="section" strong aria-labelledby="youtube-heading" className="p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="youtube-heading" className="font-display text-2xl text-ink">
            Watch together
          </h2>
          <Badge tone={playerReady ? "ready" : "pending"}>Player: {playerLabel}</Badge>
          <Badge tone={following ? "accent" : "neutral"}>{following ? "Following the host" : "Watching on your own"}</Badge>
          <Badge tone={clockReady ? "ready" : "pending"}>{clockReady ? "Clock synced" : "Syncing clock…"}</Badge>
        </div>

        {/* The player is shown whole and unaltered: nothing is ever drawn on top of it. */}
        <div
          ref={containerRef}
          className="mt-4 aspect-video min-h-[200px] w-full min-w-[200px] overflow-hidden rounded-control bg-black ring-1 ring-white/10"
        />

        <div className="mt-4 space-y-3">
          {loadError ? (
            <FormAlert tone="danger">
              {loadError} A privacy or ad-blocking extension can cause this. You can still open each video on YouTube from the queue.
            </FormAlert>
          ) : null}
          {videoError ? (
            <FormAlert tone="danger">
              {videoError.message}
              {videoError.videoId ? (
                <>
                  {" "}
                  <a
                    className="underline"
                    href={externalItemUrl("youtube", videoError.videoId) ?? undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Watch on YouTube
                  </a>
                  .
                </>
              ) : null}
              {canControl ? " You can skip to the next video." : null}
            </FormAlert>
          ) : null}
          {!visible ? (
            <FormAlert tone="info">
              The player is paused because it is not on screen. YouTube only allows playback while its player is visible. Scroll
              back to it to continue.
            </FormAlert>
          ) : null}
          {needsPress && following ? (
            <FormAlert tone="info">
              Your browser stopped the video from starting by itself. Press play inside the player above to join the room.
            </FormAlert>
          ) : null}
          {notice ? <FormAlert tone="danger">{notice}</FormAlert> : null}

          <Switch
            checked={following}
            onCheckedChange={(next) => {
              setFollowing(next);
              setNotice(null);
            }}
            label="Follow the host"
            description="When on, SONORA presses play, pause and seek on this YouTube player to match the room. You stay in control and can turn it off at any time. It never changes what YouTube shows."
          />

          <p className="text-sm leading-6 text-ink-muted">
            {hasSharedVideo ? (
              <>
                In the room: <span className="font-semibold text-ink">{current ? (titleOf(current) ?? "a YouTube video") : "a YouTube video"}</span>
                {" — "}
                {sharedPlaying ? "playing" : "paused"}.
              </>
            ) : (
              "Nothing is playing in the room yet."
            )}
          </p>
        </div>

        {canControl ? (
          <div className="mt-5 border-t border-border pt-5">
            <p className="mb-3 text-sm font-semibold text-ink">Room controls (host)</p>
            <div className="flex flex-wrap items-center gap-2.5">
              {sharedPlaying ? (
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => void send({ type: "pause" })}>
                  <Pause className="size-4" aria-hidden="true" /> Pause for everyone
                </Button>
              ) : (
                <Button
                  size="sm"
                  disabled={busy || (!hasSharedVideo && queue.length === 0)}
                  onClick={() => void send(hasSharedVideo ? { type: "play" } : { type: "next" })}
                >
                  <Play className="size-4" aria-hidden="true" /> Play for everyone
                </Button>
              )}
              <Button size="sm" variant="ghost" disabled={busy || !hasSharedVideo} onClick={() => skip(-SKIP_MS)}>
                <RotateCcw className="size-4" aria-hidden="true" /> Back 10 s
              </Button>
              <Button size="sm" variant="ghost" disabled={busy || !hasSharedVideo} onClick={() => skip(SKIP_MS)}>
                <RotateCw className="size-4" aria-hidden="true" /> Forward 10 s
              </Button>
              <Button size="sm" variant="ghost" disabled={busy || queue.length === 0} onClick={() => void send({ type: "next" })}>
                <SkipForward className="size-4" aria-hidden="true" /> Next
              </Button>
            </div>
            <p className="mt-3 text-xs leading-5 text-ink-muted">
              These buttons change the room&apos;s shared state. Each member&apos;s own player follows only if they chose to.
            </p>
          </div>
        ) : null}
      </GlassCard>

      <QueuePanel
        roomId={roomId}
        source="youtube"
        items={queue}
        viewerId={viewerId}
        members={members}
        canManage={canControl}
        currentItemId={playback?.queueItemId ?? null}
        onChanged={() => void refetch()}
        renderItem={(item) => {
          const detail = details[item.providerItemId]?.track ?? null;
          return (
          <div className="flex items-start gap-3">
            {detail?.artworkUrl ? (
              // YouTube's own thumbnail, shown as YouTube gives it (not cropped or recoloured).
              // eslint-disable-next-line @next/next/no-img-element
              <img src={detail.artworkUrl} alt="" className="aspect-video w-20 shrink-0 rounded-md bg-black/40" width={80} height={45} />
            ) : null}
            <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-ink">
              {titleOf(item) ?? `YouTube video ${item.providerItemId}`}
              {item.id === playback?.queueItemId ? <span className="ml-2 align-middle"><Badge tone="accent">In the room</Badge></span> : null}
            </p>
            {detail?.subtitle ? <p className="truncate text-xs text-ink-muted">{detail.subtitle}</p> : null}
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
              <button
                type="button"
                onClick={() => watchOnMyOwn(item)}
                disabled={!playerReady}
                className="text-xs font-semibold text-accent-text underline-offset-2 hover:underline disabled:opacity-50"
              >
                Watch on my own
              </button>
              {canControl ? (
                <button
                  type="button"
                  onClick={() => void send({ type: "load", itemId: item.id })}
                  disabled={busy}
                  className="text-xs font-semibold text-accent-text underline-offset-2 hover:underline disabled:opacity-50"
                >
                  Play for everyone
                </button>
              ) : null}
              <a
                href={externalItemUrl("youtube", item.providerItemId) ?? undefined}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-ink-muted underline-offset-2 hover:text-ink hover:underline"
              >
                Watch on YouTube <ExternalLink className="size-3" aria-hidden="true" />
              </a>
            </div>
            </div>
          </div>
          );
        }}
      />
    </div>
  );
}
