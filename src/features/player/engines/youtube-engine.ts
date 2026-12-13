import { loadYouTubeApi, playerStatusFromCode, youtubeErrorMessage, type YouTubePlayer } from "@/features/live-rooms/youtube-api";

import type { EngineEvents, PlaybackEngine, PlayerError } from "./types";

const TICK_MS = 500;

/** What each YouTube error means for the member (the codes are YouTube's own). */
function errorFor(code: number): PlayerError {
  const message = youtubeErrorMessage(code);
  if (code === 101 || code === 150) return { kind: "embedding_blocked", message };
  if (code === 100) return { kind: "unavailable", message };
  return { kind: "other", message };
}

/**
 * Plays one YouTube video at a time in YouTube's own IFrame player, inside the
 * element it is given. That element must be visible and uncovered while a video
 * plays (YouTube's rule), which the player's video dock takes care of. SONORA
 * only calls the documented methods: play, pause, seek and volume.
 */
export function createYouTubeEngine(container: HTMLElement, events: EngineEvents): PlaybackEngine {
  let player: YouTubePlayer | null = null;
  let ready: Promise<YouTubePlayer> | null = null;
  let destroyed = false;
  let output = { volume: 0.7, muted: false };
  let ticker: number | null = null;
  let pendingId: string | null = null;
  const mount = document.createElement("div");
  mount.className = "size-full";
  container.appendChild(mount);

  function applyOutput() {
    if (!player) return;
    player.setVolume(Math.round(output.volume * 100));
    if (output.muted) player.mute();
    else player.unMute();
  }

  function emitProgress() {
    if (!player) return;
    events.progress(player.getCurrentTime() || 0, player.getDuration() || 0);
  }

  function setTicker(on: boolean) {
    if (on && ticker === null) ticker = window.setInterval(emitProgress, TICK_MS);
    if (!on && ticker !== null) {
      window.clearInterval(ticker);
      ticker = null;
    }
  }

  function create(): Promise<YouTubePlayer> {
    if (ready) return ready;
    ready = new Promise<YouTubePlayer>((resolve, reject) => {
      loadYouTubeApi()
        .then((YT) => {
          if (destroyed) return;
          const instance: YouTubePlayer = new YT.Player(mount, {
            width: "100%",
            height: "100%",
            playerVars: { playsinline: 1, rel: 0, origin: window.location.origin, enablejsapi: 1 },
            events: {
              onReady: () => {
                player = instance;
                applyOutput();
                resolve(instance);
              },
              onStateChange: (event) => {
                const status = playerStatusFromCode(event.data);
                setTicker(status === "playing");
                if (status === "playing") events.status("playing");
                else if (status === "ended") events.status("ended");
                else if (status === "buffering" || status === "unstarted") events.status("loading");
                else events.status("paused");
                emitProgress();
              },
              onError: (event) => events.error(errorFor(event.data)),
              onAutoplayBlocked: () => events.error({ kind: "other", message: "Your browser blocked YouTube from starting by itself. Press play on the video." }),
            },
          });
        })
        .catch((error: unknown) => reject(error));
    }).catch((error: unknown) => {
      ready = null;
      throw { kind: "unavailable", message: error instanceof Error ? error.message : "YouTube's player could not start." } satisfies PlayerError;
    });
    return ready;
  }

  return {
    provider: "youtube",
    async load(providerId) {
      events.status("loading");
      pendingId = providerId;
      const instance = await create();
      if (destroyed || pendingId !== providerId) return;
      instance.loadVideoById({ videoId: providerId });
    },
    play() {
      player?.playVideo();
    },
    pause() {
      player?.pauseVideo();
    },
    seek(seconds) {
      player?.seekTo(Math.max(0, seconds), true);
      emitProgress();
    },
    setOutput(volume, muted) {
      output = { volume, muted };
      applyOutput();
    },
    destroy() {
      destroyed = true;
      setTicker(false);
      try {
        player?.destroy();
      } catch {
        // the frame may already be gone
      }
      player = null;
      mount.remove();
    },
  };
}
