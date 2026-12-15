"use client";

import { Music2, Pause, Play, Repeat, Repeat1, SkipBack, SkipForward, Volume1, Volume2, VolumeX } from "lucide-react";
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { GlassCard } from "@/components/ui/glass-card";
import { IconButton } from "@/components/ui/icon-button";
import { Slider } from "@/components/ui/slider";
import { LikeButton } from "@/features/library/components/like-button";
import { SeekSlider } from "@/features/player/components/seek-slider";
import { AddToPlaylistButton } from "@/features/playlists/components/add-to-playlist-button";
import { formatDuration } from "@/lib/format";
import { nextRepeatMode, type RoomCommand } from "@/lib/music/sources/playback-commands";
import { computePositionMs } from "@/lib/music/sync";
import { toSyncedState } from "@/lib/rooms/mappers";
import type { LivePlayback } from "@/lib/rooms/types";
import { cn } from "@/lib/utils/cn";

import { AudioBars } from "./audio-bars";

/** How often the progress bar redraws (the position itself is calculated, not read from a player). */
const REDRAW_MS = 250;

export interface NowPlayingInfo {
  readonly providerItemId: string;
  readonly title: string | null;
  /** The channel, from the provider. */
  readonly artist: string | null;
  readonly artworkUrl: string | null;
  readonly durationMs: number | null;
  readonly addedByName: string | null;
}

const REPEAT_LABEL = { off: "Repeat is off", all: "Repeating the whole queue", one: "Repeating this song" } as const;

/**
 * Now playing, for a room. It shows the SHARED state: the song, a progress bar
 * that moves on its own between updates (the position is worked out from the
 * server-anchored state, never polled from a player), and the room's controls.
 *
 *  - Host and moderators: previous, play/pause, next, seek, repeat. Each press is
 *    one command to the room (src/lib/music/sources/playback-commands.ts).
 *  - Everyone: volume and mute (they only change THIS browser's player), like and
 *    add to a playlist.
 *
 * The YouTube player itself is shown elsewhere, whole and unaltered. Nothing here
 * is drawn over it.
 */
export function NowPlayingCard({
  playback,
  info,
  serverNow,
  clockReady,
  canControl,
  busy,
  queueCount,
  buffering,
  playerReady,
  volume,
  muted,
  onVolume,
  onMuted,
  onCommand,
}: {
  playback: LivePlayback | null;
  /** The loaded song's details, or null when nothing is loaded. */
  info: NowPlayingInfo | null;
  serverNow: () => number;
  clockReady: boolean;
  canControl: boolean;
  busy: boolean;
  queueCount: number;
  /** This browser's YouTube player is buffering. */
  buffering: boolean;
  playerReady: boolean;
  volume: number;
  muted: boolean;
  onVolume: (volume: number) => void;
  onMuted: (muted: boolean) => void;
  onCommand: (command: RoomCommand) => void;
}) {
  const loaded = playback !== null && playback.providerItemId !== null && info !== null;
  const playing = loaded && playback.status === "playing";
  const repeat = playback?.repeatMode ?? "off";
  const RepeatIcon = repeat === "one" ? Repeat1 : Repeat;
  const title = info?.title ?? (info ? `YouTube video ${info.providerItemId}` : null);
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 50 ? Volume1 : Volume2;

  return (
    <GlassCard as="section" strong aria-labelledby="now-playing-heading" className="overflow-hidden p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="now-playing-heading" className="font-display text-2xl text-ink">
          Now playing
        </h2>
        {loaded ? <Badge tone={playing ? "live" : "neutral"}>{playing ? "Playing" : "Paused"}</Badge> : null}
        {playing && !clockReady ? <Badge tone="pending">Syncing clock…</Badge> : null}
        {loaded && playing && playerReady && buffering ? <Badge tone="pending">Buffering…</Badge> : null}
        {!playerReady ? <Badge tone="pending">Loading player…</Badge> : null}
        <Badge tone={repeat === "off" ? "neutral" : "accent"}>
          <RepeatIcon className="size-3" aria-hidden="true" /> {REPEAT_LABEL[repeat]}
        </Badge>
      </div>

      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="relative aspect-video w-full shrink-0 overflow-hidden rounded-control bg-gradient-to-br from-accent/30 via-surface-raised to-black/50 ring-1 ring-white/10 sm:w-56">
          {info?.artworkUrl ? (
            // YouTube's own thumbnail, shown as YouTube gives it (not cropped or recoloured).
            // eslint-disable-next-line @next/next/no-img-element
            <img src={info.artworkUrl} alt="" className="size-full object-contain" width={320} height={180} decoding="async" />
          ) : (
            <div className="flex size-full items-center justify-center text-ink-faint">
              <Music2 className="size-10" aria-hidden="true" />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          {loaded ? (
            <>
              <p className="font-display text-xl leading-tight text-ink [overflow-wrap:anywhere] sm:text-2xl">{title}</p>
              {info.artist ? <p className="mt-1 truncate text-sm text-ink-muted">{info.artist}</p> : null}
              {info.addedByName ? <p className="mt-1 text-xs text-ink-faint">Added by {info.addedByName}</p> : null}
              <div className="mt-2 flex items-center gap-1">
                <LikeButton track={{ provider: "youtube", providerId: info.providerItemId }} title={title ?? "this song"} />
                <AddToPlaylistButton track={{ provider: "youtube", providerId: info.providerItemId }} title={title ?? "this song"} />
              </div>
            </>
          ) : (
            <>
              <p className="font-display text-xl text-ink">Nothing is playing yet</p>
              <p className="mt-1 text-sm leading-6 text-ink-muted">
                {queueCount === 0
                  ? "Add a song to the queue below to get started."
                  : canControl
                    ? "Press play to start the first song in the queue for everyone."
                    : "The host or a moderator can start the queue."}
              </p>
            </>
          )}
          <AudioBars active={playing && !buffering} className="mt-3 max-w-md" />
        </div>
      </div>

      <Progress playback={playback} info={loaded ? info : null} serverNow={serverNow} canControl={canControl && loaded && !busy} onSeek={(positionMs) => onCommand({ type: "seek", positionMs })} />

      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        {canControl ? (
          <div className="flex items-center gap-1.5" role="group" aria-label="Room playback controls">
            <IconButton label="Previous song" tone="glass" disabled={busy || !loaded} onClick={() => onCommand({ type: "previous" })}>
              <SkipBack className="size-5" aria-hidden="true" />
            </IconButton>
            <IconButton
              label={playing ? "Pause for everyone" : loaded ? "Play for everyone" : "Start the queue for everyone"}
              tone="primary"
              size="lg"
              disabled={busy || (!loaded && queueCount === 0)}
              onClick={() => onCommand(playing ? { type: "pause" } : loaded ? { type: "play" } : { type: "next" })}
            >
              {playing ? <Pause className="size-6" aria-hidden="true" /> : <Play className="size-6" aria-hidden="true" />}
            </IconButton>
            <IconButton label="Next song" tone="glass" disabled={busy || queueCount === 0} onClick={() => onCommand({ type: "next" })}>
              <SkipForward className="size-5" aria-hidden="true" />
            </IconButton>
            <IconButton
              label={`${REPEAT_LABEL[repeat]}. Change repeat`}
              tone={repeat === "off" ? "ghost" : "glass"}
              aria-pressed={repeat !== "off"}
              disabled={busy || !playback}
              onClick={() => onCommand({ type: "repeat", mode: nextRepeatMode(repeat) })}
            >
              <RepeatIcon className={cn("size-5", repeat !== "off" && "text-accent-text")} aria-hidden="true" />
            </IconButton>
          </div>
        ) : (
          <p className="max-w-sm text-xs leading-5 text-ink-muted">
            The host and moderators decide what plays. Your volume below only changes this browser.
          </p>
        )}

        <div className="flex items-center gap-2">
          <IconButton label={muted ? "Unmute" : "Mute"} size="sm" aria-pressed={muted} onClick={() => onMuted(!muted)}>
            <VolumeIcon className="size-5" aria-hidden="true" />
          </IconButton>
          <div className="w-28 sm:w-36">
            <Slider
              label="Volume (this browser only)"
              value={muted ? 0 : volume}
              max={100}
              onChange={(next) => {
                onVolume(next);
                if (muted && next > 0) onMuted(false);
              }}
              valueText={muted ? "Muted" : `${volume} percent`}
            />
          </div>
        </div>
      </div>
    </GlassCard>
  );
}

/** The progress bar. It redraws on its own timer so the rest of the room does not re-render four times a second. */
function Progress({
  playback,
  info,
  serverNow,
  canControl,
  onSeek,
}: {
  playback: LivePlayback | null;
  info: NowPlayingInfo | null;
  serverNow: () => number;
  canControl: boolean;
  onSeek: (positionMs: number) => void;
}) {
  const running = playback?.status === "playing" && info !== null;
  const [now, setNow] = useState(() => serverNow());

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(serverNow()), REDRAW_MS);
    return () => window.clearInterval(id);
  }, [running, serverNow]);

  const durationMs = info?.durationMs ?? null;
  // While playing, `now` follows the clock; while paused the position does not depend on it.
  const positionMs =
    playback && info ? computePositionMs(toSyncedState(playback, "youtube"), running ? now : playback.anchorServerTimeMs, durationMs ?? undefined) : 0;

  if (!info) {
    return <div className="mt-5 h-1.5 rounded-full bg-ink/10" aria-hidden="true" />;
  }

  if (canControl && durationMs) {
    return (
      <div className="mt-5">
        <SeekSlider positionSec={positionMs / 1000} durationSec={durationMs / 1000} onSeek={(seconds) => onSeek(Math.round(seconds * 1000))} />
      </div>
    );
  }

  const percent = durationMs ? Math.min(100, Math.max(0, (positionMs / durationMs) * 100)) : 0;
  return (
    <div className="mt-5 flex items-center gap-3">
      <span className="w-10 text-right text-xs text-ink-faint tabular-nums">{formatDuration(positionMs / 1000)}</span>
      <div
        role="progressbar"
        aria-label="Song progress"
        aria-valuemin={0}
        aria-valuemax={durationMs ? Math.floor(durationMs / 1000) : undefined}
        aria-valuenow={durationMs ? Math.floor(positionMs / 1000) : undefined}
        aria-valuetext={durationMs ? `${formatDuration(positionMs / 1000)} of ${formatDuration(durationMs / 1000)}` : formatDuration(positionMs / 1000)}
        className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink/10"
      >
        <div className="h-full rounded-full bg-gradient-to-r from-accent to-accent-text" style={{ width: `${percent}%` }} />
      </div>
      <span className="w-10 text-xs text-ink-faint tabular-nums">{durationMs ? formatDuration(durationMs / 1000) : "--:--"}</span>
    </div>
  );
}
