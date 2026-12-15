"use client";

import { ExternalLink, Pause, Play } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { GlassCard } from "@/components/ui/glass-card";
import { useListeningBeat } from "@/features/insights/use-listening-beat";
import { recordPlay } from "@/features/library/record-play";
import {
  loadSpotifySdk,
  playerErrorDelayMs,
  spotifyPlayerErrorMessage,
  type SpotifyPlayerState,
  type SpotifyWebPlayer,
} from "@/features/live-rooms/spotify-sdk";
import { spotifyTrackIdFromUri } from "@/lib/insights/parse";
import { externalItemUrl } from "@/lib/music/sources/queue-input";
import { spotifyStatusMessage, type SpotifyStatus } from "@/lib/music/spotify/status";
import type { SpotifyTrackView } from "@/lib/music/spotify/api";
import type { LiveQueueItem, LiveRoomMember } from "@/lib/rooms/types";

import { QueuePanel } from "./queue-panel";

type Connection = "checking" | "connected" | "not_connected" | "unavailable";
type PlayerPhase = "off" | "starting" | "ready" | "error";

interface TokenBody {
  ok: boolean;
  data?: { accessToken: string; expiresAt: number };
  error?: { code: string; message: string };
}

export function SpotifyRoom({
  roomId,
  queue,
  viewerId,
  members,
  canManage,
  configured,
  initialStatus,
  refetch,
}: {
  roomId: string;
  queue: readonly LiveQueueItem[];
  viewerId: string;
  members: readonly LiveRoomMember[];
  canManage: boolean;
  /** Whether this SONORA server has Spotify set up at all. */
  configured: boolean;
  /** The result of a sign-in the member just came back from, if any. */
  initialStatus: SpotifyStatus | null;
  refetch: () => Promise<boolean>;
}) {
  const [connection, setConnection] = useState<Connection>(configured ? "checking" : "unavailable");
  const [phase, setPhase] = useState<PlayerPhase>("off");
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [now, setNow] = useState<SpotifyPlayerState | null>(null);
  const [notice, setNotice] = useState<{ tone: "danger" | "info" | "success"; text: string } | null>(() => {
    if (!initialStatus) return null;
    const message = spotifyStatusMessage(initialStatus);
    return { tone: message.tone === "error" ? "danger" : message.tone, text: message.text };
  });
  const [tracks, setTracks] = useState<Readonly<Record<string, SpotifyTrackView | "unavailable">>>({});

  // Listening time: only while this member's own Spotify player says it is playing, and the song must be one in the room's queue (the database checks that too).
  useListeningBeat({ roomId, active: now !== null && !now.paused, trackId: spotifyTrackIdFromUri(now?.track_window?.current_track?.uri) });

  const playerRef = useRef<SpotifyWebPlayer | null>(null);
  const tokenRef = useRef<{ token: string; expiresAt: number } | null>(null);
  const requestedRef = useRef(new Set<string>());
  const mountedRef = useRef(true);
  const startedAtRef = useRef(0);
  const readyRef = useRef(false);
  const failureShownRef = useRef(false);
  const errorTimerRef = useRef<number | null>(null);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /** A working Spotify token for this member, from SONORA's server (the refresh token never leaves it). */
  const getToken = useCallback(async (): Promise<string> => {
    const cached = tokenRef.current;
    if (cached && cached.expiresAt - Date.now() > 60_000) return cached.token;
    const response = await fetch("/api/v1/music/spotify/token", { cache: "no-store" });
    const body = (await response.json()) as TokenBody;
    if (!body.ok || !body.data) {
      tokenRef.current = null;
      throw new Error(body.error?.code ?? "unavailable");
    }
    tokenRef.current = { token: body.data.accessToken, expiresAt: body.data.expiresAt };
    return body.data.accessToken;
  }, []);

  // Is Spotify connected for this member? Asking the token route is the check.
  useEffect(() => {
    if (!configured) return;
    let cancelled = false;
    getToken()
      .then(() => !cancelled && setConnection("connected"))
      .catch((error: unknown) => {
        if (cancelled) return;
        setConnection(error instanceof Error && error.message === "not_found" ? "not_connected" : "unavailable");
      });
    return () => {
      cancelled = true;
    };
  }, [configured, getToken]);

  // Drop the "?spotify=" result from the address once it has been shown.
  useEffect(() => {
    if (!initialStatus) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("spotify");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, [initialStatus]);

  // Names and covers come straight from Spotify, per member, and are never saved by SONORA.
  // Keyed on the list of track ids (not on the queue array, which is rebuilt on every live
  // refresh), and a lookup is never abandoned half-way, so a refresh cannot lose a result.
  const trackIds = queue.map((item) => item.providerItemId).join(",");
  useEffect(() => {
    if (connection !== "connected" || trackIds === "") return;
    (async () => {
      for (const id of trackIds.split(",")) {
        if (requestedRef.current.has(id)) continue;
        requestedRef.current.add(id);
        let result: SpotifyTrackView | "unavailable" = "unavailable";
        try {
          const response = await fetch(`/api/v1/music/spotify/track?id=${encodeURIComponent(id)}`, { cache: "no-store" });
          const body = (await response.json()) as { ok: boolean; data?: { track: SpotifyTrackView } };
          if (body.ok && body.data) result = body.data.track;
        } catch {
          // shown as "details unavailable"
        }
        if (!mountedRef.current) return;
        setTracks((current) => ({ ...current, [id]: result }));
      }
    })();
  }, [connection, trackIds]);

  // Leave the Spotify device when the page closes.
  useEffect(
    () => () => {
      if (errorTimerRef.current !== null) window.clearTimeout(errorTimerRef.current);
      playerRef.current?.disconnect();
      playerRef.current = null;
    },
    [],
  );

  async function startPlayer() {
    setNotice(null);
    setPhase("starting");
    if (errorTimerRef.current !== null) window.clearTimeout(errorTimerRef.current);
    errorTimerRef.current = null;
    readyRef.current = false;
    failureShownRef.current = false;
    startedAtRef.current = Date.now();
    try {
      const Spotify = await loadSpotifySdk();
      const player = new Spotify.Player({
        name: "SONORA (this browser)",
        volume: 0.6,
        getOAuthToken: (callback) => {
          getToken().then(callback, () => {
            setPhase("error");
            setNotice({ tone: "danger", text: "Spotify did not give SONORA a token. Disconnect and connect Spotify again." });
          });
        },
      });
      player.addListener("ready", ({ device_id }) => {
        readyRef.current = true;
        if (errorTimerRef.current !== null) window.clearTimeout(errorTimerRef.current);
        errorTimerRef.current = null;
        setDeviceId(device_id);
        setPhase("ready");
      });
      player.addListener("not_ready", () => {
        setDeviceId(null);
        setPhase("starting");
      });
      player.addListener("player_state_changed", setNow);
      for (const kind of ["initialization_error", "authentication_error", "account_error", "playback_error"] as const) {
        player.addListener(kind, () => {
          const show = () => {
            if (!mountedRef.current) return;
            setNotice({ tone: "danger", text: spotifyPlayerErrorMessage(kind) });
            if (kind !== "playback_error") {
              failureShownRef.current = true;
              setPhase("error");
            }
          };
          const delay = playerErrorDelayMs(kind, Date.now() - startedAtRef.current);
          if (delay === 0) {
            show();
            return;
          }
          // A sign-in complaint during start-up is only real if the player never becomes ready.
          if (readyRef.current || errorTimerRef.current !== null) return;
          errorTimerRef.current = window.setTimeout(() => {
            errorTimerRef.current = null;
            // Not if a clearer start-up failure is already on screen.
            if (!readyRef.current && !failureShownRef.current) show();
          }, delay);
        });
      }
      player.addListener("autoplay_failed", () => {
        setNotice({ tone: "info", text: "Your browser blocked Spotify from starting by itself. Press play on a track again." });
      });
      playerRef.current = player;
      // Part of the click that started this: lets the browser allow sound.
      await player.activateElement();
      if (!(await player.connect())) {
        setPhase("error");
        setNotice({ tone: "danger", text: "Spotify's player could not start in this browser." });
      }
    } catch (error) {
      setPhase("error");
      setNotice({ tone: "danger", text: error instanceof Error ? error.message : "Spotify's player could not start." });
    }
  }

  async function playItem(item: LiveQueueItem) {
    setNotice(null);
    if (!deviceId) {
      setNotice({ tone: "info", text: "Start the Spotify player first, then press play on a track." });
      return;
    }
    try {
      const token = await getToken();
      const response = await fetch(`https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(deviceId)}`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ uris: [`spotify:track:${item.providerItemId}`] }),
      });
      if (response.ok) {
        recordPlay({ provider: "spotify", providerId: item.providerItemId });
        return;
      }
      const reasons: Record<number, string> = {
        401: "Your Spotify connection has ended. Disconnect and connect again.",
        403: "Spotify did not allow playback. It needs Premium, and the account must be on the app's tester list.",
        404: "Spotify could not find this browser as a device. Start the player again.",
        429: "Spotify asked SONORA to slow down. Try again in a moment.",
      };
      setNotice({ tone: "danger", text: reasons[response.status] ?? "Spotify could not play that track. Try opening it in Spotify instead." });
    } catch {
      setNotice({ tone: "danger", text: "Spotify did not answer. Check your connection and try again." });
    }
  }

  async function disconnect() {
    if (errorTimerRef.current !== null) window.clearTimeout(errorTimerRef.current);
    errorTimerRef.current = null;
    playerRef.current?.disconnect();
    playerRef.current = null;
    tokenRef.current = null;
    requestedRef.current = new Set();
    setTracks({});
    setNow(null);
    setDeviceId(null);
    setPhase("off");
    try {
      await fetch("/api/v1/music/spotify/disconnect", { method: "POST" });
      setConnection("not_connected");
      setNotice({ tone: "info", text: "Spotify is disconnected from SONORA on this browser." });
    } catch {
      setNotice({ tone: "danger", text: "Spotify could not be disconnected. Try again." });
    }
  }

  const connectHref = `/auth/spotify/start?next=${encodeURIComponent(`/rooms/${roomId}`)}`;
  const track = now?.track_window.current_track ?? null;
  const playing = now !== null && !now.paused;

  const connectionBadge =
    connection === "connected" ? (
      <Badge tone="ready">Spotify: connected</Badge>
    ) : connection === "checking" ? (
      <Badge tone="pending">Spotify: checking…</Badge>
    ) : connection === "unavailable" ? (
      <Badge tone="pending">Spotify: unavailable</Badge>
    ) : (
      <Badge tone="pending">Spotify: not connected</Badge>
    );
  const phaseBadge =
    phase === "ready" ? (
      <Badge tone={playing ? "live" : "ready"}>{playing ? "Playing on your Spotify" : "Player ready"}</Badge>
    ) : phase === "starting" ? (
      <Badge tone="pending">Player starting…</Badge>
    ) : phase === "error" ? (
      <Badge tone="live">Player problem</Badge>
    ) : (
      <Badge tone="neutral">Player not started</Badge>
    );

  return (
    <div className="space-y-6">
      <GlassCard as="section" strong aria-labelledby="spotify-heading" className="p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="spotify-heading" className="font-display text-2xl text-ink">
            Listen on your Spotify
          </h2>
          {connectionBadge}
          {connection === "connected" ? phaseBadge : null}
        </div>

        <p className="mt-3 text-sm leading-6 text-ink-muted">
          This room shares a queue, not a sound. Everyone plays tracks on their own Spotify Premium account, so nobody is in
          step with anyone else. That is how Spotify allows apps to work.
        </p>

        <div className="mt-4 space-y-3">
          {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}

          {connection === "unavailable" && !configured ? (
            <FormAlert tone="info">
              Spotify is not set up on this SONORA server yet. You can still see the queue and open each track in Spotify.
            </FormAlert>
          ) : null}

          {connection === "not_connected" ? (
            <div className="glass rounded-control p-4">
              <p className="text-sm font-semibold text-ink">Connect your Spotify account</p>
              <p className="mt-1 text-sm leading-6 text-ink-muted">
                You sign in on Spotify&apos;s own page. SONORA never sees your Spotify password. It asks only to play music on your
                account and control your player. You need Spotify Premium, and while SONORA is in Spotify&apos;s personal tier,
                your account must be on its tester list.
              </p>
              <a href={connectHref} className={buttonClasses({ size: "md", className: "mt-3" })}>
                Connect Spotify
              </a>
            </div>
          ) : null}

          {connection === "connected" ? (
            <div className="flex flex-wrap items-center gap-3">
              {phase === "off" || phase === "error" ? (
                <Button size="md" onClick={() => void startPlayer()}>
                  <Play className="size-4" aria-hidden="true" /> {phase === "error" ? "Try the player again" : "Start Spotify player"}
                </Button>
              ) : null}
              {phase === "ready" ? (
                <Button size="md" variant="secondary" disabled={!now} onClick={() => void playerRef.current?.togglePlay()}>
                  {playing ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
                  {playing ? "Pause" : "Resume"}
                </Button>
              ) : null}
              <Button size="md" variant="ghost" onClick={() => void disconnect()}>
                Disconnect Spotify
              </Button>
            </div>
          ) : null}

          {connection === "connected" && phase === "off" ? (
            <p className="text-xs leading-5 text-ink-muted">
              Starting the player makes this browser tab show up as a device called &ldquo;SONORA (this browser)&rdquo; in your Spotify
              account. Sound comes from Spotify to this tab, and SONORA never handles the audio.
            </p>
          ) : null}
        </div>

        {track ? (
          <div className="mt-5 flex items-center gap-4 border-t border-border pt-5">
            {track.album.images[0] ? (
              // Spotify's cover is shown as Spotify provides it, unaltered.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={track.album.images[0].url} alt={`Cover of ${track.album.name}`} className="size-16 rounded-lg" width={64} height={64} decoding="async" />
            ) : null}
            <div className="min-w-0">
              <p className="text-xs font-semibold tracking-[0.14em] text-accent-text uppercase">Now playing for you</p>
              <p className="truncate text-base font-semibold text-ink">{track.name}</p>
              <p className="truncate text-sm text-ink-muted">{track.artists.map((artist) => artist.name).join(", ")}</p>
            </div>
          </div>
        ) : null}

        <p className="mt-5 text-xs leading-5 text-ink-muted">
          Track details, artwork and playback come from Spotify. Every track links back to Spotify.
        </p>
      </GlassCard>

      <QueuePanel
        roomId={roomId}
        source="spotify"
        items={queue}
        viewerId={viewerId}
        members={members}
        canManage={canManage}
        currentItemId={null}
        onChanged={() => void refetch()}
        renderItem={(item) => {
          const info = tracks[item.providerItemId];
          const detail = info && info !== "unavailable" ? info : null;
          return (
            <div className="flex items-center gap-3">
              {detail?.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={detail.imageUrl} alt="" className="size-10 shrink-0 rounded-md" width={40} height={40} loading="lazy" decoding="async" />
              ) : null}
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink">
                  {detail ? detail.name : info === "unavailable" ? "Spotify track (details unavailable)" : "Spotify track"}
                </p>
                {detail ? <p className="truncate text-xs text-ink-muted">{detail.artists.join(", ")}</p> : null}
                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                  {phase === "ready" ? (
                    <button
                      type="button"
                      onClick={() => void playItem(item)}
                      className="text-xs font-semibold text-accent-text underline-offset-2 hover:underline"
                    >
                      Play on my Spotify
                    </button>
                  ) : null}
                  <a
                    href={externalItemUrl("spotify", item.providerItemId) ?? undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-ink-muted underline-offset-2 hover:text-ink hover:underline"
                  >
                    Open in Spotify <ExternalLink className="size-3" aria-hidden="true" />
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
