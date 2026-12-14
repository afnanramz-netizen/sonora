"use client";

import { Ear, MicOff, RefreshCw, Volume2, VolumeX } from "lucide-react";

import { Avatar } from "@/components/ui/avatar";
import { IconButton } from "@/components/ui/icon-button";
import { hueFromId } from "@/lib/profiles/profile";
import { cn } from "@/lib/utils/cn";

import type { VoiceParticipantView } from "../engine/types";

/**
 * One person in voice: their avatar (ringed and glowing with their REAL speaking
 * level), their name, whether their microphone is off, and honestly how the
 * connection to them is. A connection is only "connected" when it is.
 */
export function VoiceTile({
  participant,
  name,
  avatarUrl,
  speaking,
  relayAvailable,
  onToggleMuteForMe,
  onRetry,
}: {
  participant: VoiceParticipantView;
  name: string;
  avatarUrl: string | null;
  speaking: boolean;
  relayAvailable: boolean;
  onToggleMuteForMe: () => void;
  onRetry: () => void;
}) {
  const { isMe, muted, listenOnly, link, mutedByMe, attempts } = participant;
  const status =
    isMe || link === "connected"
      ? null
      : link === "failed"
        ? "Couldn't connect"
        : link === "reconnecting"
          ? `Reconnecting${attempts > 1 ? ` (try ${attempts})` : "…"}`
          : "Connecting…";

  return (
    <li className="flex w-[4.75rem] shrink-0 flex-col items-center gap-1.5 text-center" aria-label={`${isMe ? "You" : name}${muted ? ", microphone off" : ""}${listenOnly ? ", listening only" : ""}${status ? `, ${status}` : ""}`}>
      <span className="relative">
        <span className="sn-voice-glow" data-voice-user={participant.userId}>
          <Avatar name={name} hue={hueFromId(participant.userId)} src={avatarUrl} size="lg" speaking={speaking} />
        </span>
        {muted || listenOnly ? (
          <span className="absolute -right-1 -bottom-1 flex size-5 items-center justify-center rounded-full bg-canvas text-ink-muted ring-1 ring-border-strong" title={listenOnly ? "Listening only" : "Microphone off"}>
            {listenOnly ? <Ear className="size-3" aria-hidden="true" /> : <MicOff className="size-3 text-danger" aria-hidden="true" />}
          </span>
        ) : null}
      </span>
      <span className="w-full truncate text-xs font-semibold text-ink">{isMe ? "You" : name}</span>
      {status ? (
        <span className={cn("text-[10px] leading-3 font-medium", link === "failed" ? "text-danger" : "text-ink-muted")}>
          {status}
          {link === "failed" && !relayAvailable ? <span className="block text-ink-faint">may need a relay</span> : null}
        </span>
      ) : (
        <span className="flex h-3 items-center gap-1 text-[10px] leading-3 text-ink-faint">
          <span className={cn("size-1.5 rounded-full", isMe ? "bg-accent-hi" : "bg-success")} aria-hidden="true" />
          {isMe ? "Connected" : "Live"}
        </span>
      )}
      {!isMe ? (
        link === "failed" ? (
          <IconButton label={`Try connecting to ${name} again`} size="sm" tone="ghost" className="size-9" onClick={onRetry}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
          </IconButton>
        ) : (
          <IconButton
            label={mutedByMe ? `Hear ${name} again` : `Mute ${name} for me`}
            size="sm"
            tone="ghost"
            className="size-9"
            aria-pressed={mutedByMe}
            onClick={onToggleMuteForMe}
          >
            {mutedByMe ? <VolumeX className="size-3.5 text-danger" aria-hidden="true" /> : <Volume2 className="size-3.5" aria-hidden="true" />}
          </IconButton>
        )
      ) : null}
    </li>
  );
}
