import {
  loadSpotifySdk,
  playerErrorDelayMs,
  spotifyPlayerErrorMessage,
  type SpotifyPlayerState,
  type SpotifyWebPlayer,
} from "@/features/live-rooms/spotify-sdk";
import { spotifyTrackEnded, spotifyUri } from "@/lib/music/player/spotify-state";

import type { EngineEvents, PlaybackEngine, PlayerError } from "./types";

const READY_TIMEOUT_MS = 20_000;
const TICK_MS = 500;

interface TokenBody {
  ok: boolean;
  data?: { accessToken: string; expiresAt: number };
  error?: { code: string };
}

/** A working Spotify access token for this member, from SONORA's server (the refresh token never leaves it). */
export function createTokenSource(): () => Promise<string> {
  let cached: { token: string; expiresAt: number } | null = null;
  return async () => {
    if (cached && cached.expiresAt - Date.now() > 60_000) return cached.token;
    let body: TokenBody;
    try {
      const response = await fetch("/api/v1/music/spotify/token", { cache: "no-store" });
      body = (await response.json()) as TokenBody;
    } catch {
      throw new Error("unavailable");
    }
    if (!body.ok || !body.data) {
      cached = null;
      throw new Error(body.error?.code ?? "unavailable");
    }
    cached = { token: body.data.accessToken, expiresAt: body.data.expiresAt };
    return body.data.accessToken;
  };
}

export type SpotifyEngine = PlaybackEngine & {
  /**
   * Starts Spotify's web player (the member's browser becomes one of their own
   * Spotify devices). Call it straight from a click: the browser only allows
   * sound for a player that was woken up by a click.
   */
  prepare(): Promise<void>;
};

/**
 * Plays one Spotify song at a time in the member's own browser with Spotify's
 * Web Playback SDK, on their own Premium account. The audio goes from Spotify
 * to this browser; SONORA never handles it, and nothing is shared with anyone.
 */
export function createSpotifyEngine(getToken: () => Promise<string>, events: EngineEvents): SpotifyEngine {
  let player: SpotifyWebPlayer | null = null;
  let ready: Promise<string> | null = null;
  let expectedUri: string | null = null;
  let hasPlayed = false;
  let endedSent = false;
  let destroyed = false;
  let output = { volume: 0.7, muted: false };
  // Spotify only reports its position when something changes, so the position in between is worked out.
  let anchor = { positionMs: 0, at: 0, playing: false, durationMs: 0 };
  let ticker: number | null = null;

  const fail = (error: PlayerError) => {
    if (!destroyed) events.error(error);
  };

  function positionNow(): number {
    if (!anchor.playing) return anchor.positionMs;
    const moved = anchor.positionMs + (performance.now() - anchor.at);
    return anchor.durationMs > 0 ? Math.min(moved, anchor.durationMs) : moved;
  }

  function emitProgress() {
    events.progress(positionNow() / 1000, anchor.durationMs / 1000);
  }

  function ensureTicker() {
    if (ticker !== null) return;
    ticker = window.setInterval(emitProgress, TICK_MS);
  }

  function onState(state: SpotifyPlayerState | null) {
    if (!state || destroyed || !expectedUri) return;
    // Some other song (started from a Spotify app, say) is not ours to report.
    if (state.track_window.current_track.uri !== expectedUri) return;

    anchor = { positionMs: state.position, at: performance.now(), playing: !state.paused, durationMs: state.duration };
    if (!state.paused) hasPlayed = true;

    if (spotifyTrackEnded(state, hasPlayed)) {
      anchor = { ...anchor, playing: false };
      if (!endedSent) {
        endedSent = true;
        events.status("ended");
      }
      return;
    }
    if (state.paused && !hasPlayed) return; // still starting up
    events.status(state.paused ? "paused" : "playing");
    emitProgress();
  }

  function create(): Promise<string> {
    if (ready) return ready;
    const startedAt = Date.now();
    ready = new Promise<string>((resolve, reject) => {
      let isReady = false;
      let errorTimer: number | null = null;
      let unsupported = false;
      const timeout = window.setTimeout(() => {
        if (!isReady) reject(new Error("timeout"));
      }, READY_TIMEOUT_MS);

      loadSpotifySdk()
        .then(async (Spotify) => {
          if (destroyed) return;
          const instance = new Spotify.Player({
            name: "SONORA (this browser)",
            volume: output.muted ? 0 : output.volume,
            getOAuthToken: (callback) => {
              getToken().then(callback, () => {
                fail({ kind: "spotify_auth", message: "Spotify did not give SONORA a token. Disconnect and connect Spotify again." });
              });
            },
          });
          player = instance;
          instance.addListener("ready", ({ device_id }) => {
            isReady = true;
            if (errorTimer !== null) window.clearTimeout(errorTimer);
            window.clearTimeout(timeout);
            resolve(device_id);
          });
          instance.addListener("player_state_changed", onState);
          for (const kind of ["initialization_error", "authentication_error", "account_error", "playback_error"] as const) {
            instance.addListener(kind, () => {
              const show = () => {
                // "This browser cannot run Spotify's player" is the real cause: a sign-in complaint that follows it is only a side effect.
                if (unsupported) return;
                if (kind === "initialization_error") unsupported = true;
                const error: PlayerError = {
                  kind: kind === "account_error" ? "spotify_account" : kind === "authentication_error" ? "spotify_auth" : kind === "initialization_error" ? "browser_unsupported" : "other",
                  message: spotifyPlayerErrorMessage(kind),
                };
                fail(error);
                if (!isReady && kind !== "playback_error") reject(new Error(error.kind));
              };
              const delay = playerErrorDelayMs(kind, Date.now() - startedAt);
              if (delay === 0) return show();
              // A sign-in complaint during start-up is real only if the player never becomes ready.
              if (isReady || errorTimer !== null) return;
              errorTimer = window.setTimeout(() => {
                errorTimer = null;
                if (!isReady) show();
              }, delay);
            });
          }
          instance.addListener("autoplay_failed", () => {
            fail({ kind: "other", message: "Your browser blocked Spotify from starting by itself. Press play again." });
          });
          await instance.activateElement();
          if (!(await instance.connect())) reject(new Error("connect"));
        })
        .catch((error: unknown) => reject(error instanceof Error ? error : new Error("start")));
    }).catch((error: unknown) => {
      ready = null;
      throw error;
    });
    return ready;
  }

  async function load(providerId: string): Promise<void> {
    events.status("loading");
    hasPlayed = false;
    endedSent = false;
    expectedUri = spotifyUri(providerId);
    anchor = { positionMs: 0, at: performance.now(), playing: false, durationMs: 0 };
    let device: string;
    try {
      device = await create();
    } catch (error) {
      if (destroyed) return;
      const known = error instanceof Error ? error.message : "";
      if (known === "spotify_account" || known === "spotify_auth" || known === "browser_unsupported") return; // already reported
      throw { kind: "other", message: "Spotify's player could not start in this browser. A privacy or ad-blocking extension can cause this." } satisfies PlayerError;
    }
    let token: string;
    try {
      token = await getToken();
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      throw (code === "not_found"
        ? { kind: "spotify_not_connected", message: "Connect your Spotify account to play Spotify songs here." }
        : { kind: "spotify_auth", message: "Spotify did not give SONORA a token. Disconnect and connect Spotify again." }) satisfies PlayerError;
    }
    let response: Response;
    try {
      response = await fetch(`https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(device)}`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ uris: [expectedUri] }),
      });
    } catch {
      throw { kind: "unavailable", message: "Spotify did not answer. Check your connection and try again." } satisfies PlayerError;
    }
    if (!response.ok) {
      const reasons: Record<number, PlayerError> = {
        401: { kind: "spotify_auth", message: "Your Spotify connection has ended. Disconnect and connect again." },
        403: { kind: "spotify_account", message: "Spotify did not allow playback. It needs Premium, and the account must be on the app's tester list." },
        404: { kind: "other", message: "Spotify could not find this browser as a device. Press play again." },
        429: { kind: "unavailable", message: "Spotify asked SONORA to slow down. Try again in a moment." },
      };
      throw reasons[response.status] ?? ({ kind: "unavailable", message: "Spotify could not play that song. Try opening it in Spotify instead." } satisfies PlayerError);
    }
    ensureTicker();
  }

  return {
    provider: "spotify",
    prepare: async () => {
      await create();
    },
    load,
    play() {
      void player?.resume().catch(() => undefined);
    },
    pause() {
      void player?.pause().catch(() => undefined);
    },
    seek(seconds) {
      const ms = Math.max(0, Math.round(seconds * 1000));
      anchor = { ...anchor, positionMs: ms, at: performance.now() };
      void player?.seek(ms).catch(() => undefined);
      emitProgress();
    },
    setOutput(volume, muted) {
      output = { volume, muted };
      void player?.setVolume(muted ? 0 : volume).catch(() => undefined);
    },
    destroy() {
      destroyed = true;
      if (ticker !== null) window.clearInterval(ticker);
      ticker = null;
      player?.disconnect();
      player = null;
      ready = null;
    },
  };
}
