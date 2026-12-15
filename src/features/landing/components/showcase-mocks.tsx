"use client";

import { Mic, MicOff, Pause, Play, Square } from "lucide-react";
import { useState, type ReactNode } from "react";

import { AudioWaveform } from "@/components/music/audio-waveform";
import { CoverArt } from "@/components/music/cover-art";
import { Avatar } from "@/components/ui/avatar";
import { AvatarGroup } from "@/components/ui/avatar-group";
import { Badge } from "@/components/ui/badge";
import { GlassCard } from "@/components/ui/glass-card";
import { getTrackView, getUser, trackViews } from "@/lib/mock-data/lookup";
import { cn } from "@/lib/utils/cn";
import type { UserSummary } from "@/types/content";

/**
 * Small illustrations for the landing page, built from the real components.
 * They show what each feature looks like; none of them connects to anything,
 * and every person and song in them is made up. The frame says so out loud.
 */

function PreviewFrame({ label, children }: { label: string; children: ReactNode }) {
  return (
    <GlassCard strong className="relative p-5 sm:p-7">
      <Badge tone="demo" className="absolute top-4 right-4">
        {label}
      </Badge>
      {children}
      <p className="mt-5 text-xs text-ink-faint">Made-up people and songs, for illustration.</p>
    </GlassCard>
  );
}

export function ListeningPreview() {
  const [playing, setPlaying] = useState(true);
  const track = getTrackView("t-midnight-dreams");
  const listeners = ["u-sarah", "u-mike", "u-emma"]
    .map((id) => getUser(id))
    .filter((user): user is UserSummary => Boolean(user));
  if (!track) return null;

  return (
    <PreviewFrame label="Illustration">
      <div className="flex items-center gap-4">
        <div className="size-20 shrink-0 overflow-hidden rounded-card sm:size-24">
          <CoverArt spec={track.cover} />
        </div>
        <div className="min-w-0">
          <p className="truncate text-lg font-bold text-ink">{track.title}</p>
          <p className="truncate text-sm text-ink-muted">{track.artistName}</p>
          <div className="mt-2 flex items-center gap-2">
            <AvatarGroup users={listeners} size="xs" max={3} />
            <span className="text-xs font-semibold text-accent-text">Following the host</span>
          </div>
        </div>
      </div>
      <AudioWaveform playing={playing} seed={3} bars={48} className="mt-5 h-20" />
      <div className="mt-3 flex items-center gap-4">
        <button
          type="button"
          onClick={() => setPlaying((value) => !value)}
          aria-label={playing ? "Pause the illustration" : "Play the illustration"}
          aria-pressed={playing}
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[image:var(--btn-bg)] text-[color:var(--btn-ink)] shadow-[var(--btn-shadow)] transition-transform active:scale-95"
        >
          {playing ? <Pause className="size-5" aria-hidden="true" /> : <Play className="size-5 translate-x-px" aria-hidden="true" />}
        </button>
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-ink/15" aria-hidden="true">
          <div className="h-full w-3/5 rounded-full bg-[image:var(--btn-bg)]" />
        </div>
        <span className="text-xs font-semibold text-ink-faint tabular-nums">2:14 / 3:45</span>
      </div>
    </PreviewFrame>
  );
}

export function VoicePreview() {
  const names = ["u-sarah", "u-mike", "u-emma", "u-noah", "u-lisa", "u-david"];
  const speaking = new Set(["u-sarah", "u-noah"]);
  const muted = new Set(["u-mike", "u-david"]);

  return (
    <PreviewFrame label="Illustration">
      <p className="text-sm font-semibold text-ink-muted">Voice chat · 6 people</p>
      <ul className="mt-5 grid grid-cols-3 gap-4">
        {names.map((id) => {
          const user = getUser(id);
          if (!user) return null;
          const isSpeaking = speaking.has(id);
          const isMuted = muted.has(id);
          return (
            <li key={id} className="flex flex-col items-center gap-2 text-center">
              <span className={cn("rounded-full", isSpeaking && "animate-pulse-ring")}>
                <Avatar name={user.name} hue={user.hue} size="lg" speaking={isSpeaking} />
              </span>
              <span className="max-w-full truncate text-xs font-semibold text-ink">
                {user.name.split(" ")[0]}
              </span>
              {isMuted ? (
                <MicOff className="size-3.5 text-ink-faint" aria-label="Muted" />
              ) : (
                <Mic className="size-3.5 text-accent-text" aria-label={isSpeaking ? "Speaking" : "Unmuted"} />
              )}
            </li>
          );
        })}
      </ul>
    </PreviewFrame>
  );
}

export function ScreenSharePreview() {
  return (
    <PreviewFrame label="Illustration">
      <div className="overflow-hidden rounded-card border border-border-strong bg-canvas-2/80">
        <div className="flex items-center gap-1.5 border-b border-border px-4 py-2.5">
          <span className="size-2.5 rounded-full bg-danger/70" />
          <span className="size-2.5 rounded-full bg-warning/70" />
          <span className="size-2.5 rounded-full bg-success/70" />
          <span className="ml-3 truncate text-xs font-semibold text-ink-faint">Lyrics &amp; visualizer</span>
        </div>
        <div className="relative aspect-video overflow-hidden bg-gradient-to-br from-accent/25 via-canvas-2 to-accent-hi/20 p-6">
          <p className="font-display text-3xl leading-tight text-ink sm:text-4xl">
            Hold on to the
            <br />
            <span className="text-accent-text italic">quiet frequencies</span>
          </p>
          <div className="absolute inset-x-6 bottom-5 space-y-2" aria-hidden="true">
            <div className="h-1.5 w-2/3 rounded-full bg-ink/20" />
            <div className="h-1.5 w-1/2 rounded-full bg-ink/10" />
          </div>
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Avatar name="Sarah Chen" hue={330} size="xs" /> Someone is sharing
        </p>
        <span className="inline-flex h-9 items-center gap-2 rounded-full border border-danger/45 bg-danger/10 px-4 text-xs font-bold text-danger">
          <Square className="size-3 fill-current" aria-hidden="true" /> Stop sharing
        </span>
      </div>
    </PreviewFrame>
  );
}

export function DiscoverPreview() {
  const picks = trackViews.slice(0, 6);
  return (
    <PreviewFrame label="Illustration">
      <ul className="grid grid-cols-3 gap-3">
        {picks.map((track) => (
          <li key={track.id}>
            <div className="aspect-square overflow-hidden rounded-[0.9rem]">
              <CoverArt spec={track.cover} />
            </div>
            <p className="mt-2 truncate text-xs font-bold text-ink">{track.title}</p>
            <p className="truncate text-[11px] text-ink-faint">{track.artistName}</p>
          </li>
        ))}
      </ul>
    </PreviewFrame>
  );
}

export function ChatPreview() {
  return (
    <PreviewFrame label="Illustration">
      <ul className="space-y-3" aria-label="Example conversation">
        <li className="flex items-end gap-2.5">
          <Avatar name="Ava Lindqvist" hue={200} size="sm" />
          <p className="max-w-[78%] rounded-2xl rounded-bl-md border border-border bg-ink/5 px-3.5 py-2 text-sm text-ink">Did you hear the new one from the playlist?</p>
        </li>
        <li className="flex flex-row-reverse items-end gap-2.5">
          <Avatar name="Ben Okafor" hue={20} size="sm" />
          <p className="max-w-[78%] rounded-2xl rounded-br-md border border-accent/30 bg-accent/10 px-3.5 py-2 text-sm text-ink">Adding it to the queue right now.</p>
        </li>
        <li className="flex items-end gap-2.5">
          <Avatar name="Ava Lindqvist" hue={200} size="sm" />
          <div>
            <p className="rounded-2xl rounded-bl-md border border-border bg-ink/5 px-3.5 py-2 text-sm text-ink">Perfect. Turn it up.</p>
            <span className="mt-1.5 inline-flex h-7 items-center gap-1 rounded-full border border-accent/40 bg-accent/15 px-2 text-xs font-semibold text-ink">
              <span aria-hidden="true">🔥</span>
              <span>2</span>
              <span className="sr-only">reactions</span>
            </span>
          </div>
        </li>
      </ul>
    </PreviewFrame>
  );
}
