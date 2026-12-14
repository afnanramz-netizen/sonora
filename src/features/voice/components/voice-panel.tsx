"use client";

import { AudioLines, ChevronDown, Headphones, Loader2, Mic, MicOff, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { IconButton } from "@/components/ui/icon-button";
import type { LiveRoomMember } from "@/lib/rooms/types";
import type { VoiceConnectionSummary } from "@/lib/voice/mesh-plan";
import { cn } from "@/lib/utils/cn";

import { useLevelGlow } from "../hooks/use-level-glow";
import { useVoice } from "../hooks/use-voice";
import type { VoiceControllerOverrides } from "../voice-controller";
import { VoiceControls } from "./voice-controls";
import { VoiceStage } from "./voice-stage";
import { VoiceTile } from "./voice-tile";

const SUMMARY: Record<VoiceConnectionSummary, { label: string; tone: BadgeTone }> = {
  alone: { label: "Just you so far", tone: "neutral" },
  connected: { label: "Connected", tone: "ready" },
  connecting: { label: "Connecting…", tone: "pending" },
  partial: { label: "Some connections failed", tone: "pending" },
  failed: { label: "Couldn't connect", tone: "live" },
};

/**
 * Voice chat for a listening room: a floating pill that opens into a panel. Nothing
 * is started until someone presses Join: no microphone, no connections.
 * See docs/PHASE7_VOICE_CHAT.md.
 */
export function VoicePanel({
  roomId,
  viewerId,
  members,
  roomClosed,
  overrides,
}: {
  roomId: string;
  viewerId: string;
  members: readonly LiveRoomMember[];
  roomClosed: boolean;
  /** Stand-ins for tests and previews only. */
  overrides?: VoiceControllerOverrides;
}) {
  const { controller, snapshot } = useVoice(roomId, viewerId, overrides);
  const { voice, peek, availability } = snapshot;
  const levels = controller.levels;
  const toast = useToast();
  const [expanded, setExpanded] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const speaking = useSyncExternalStore(levels.subscribe, levels.getSpeakingSnapshot, levels.getSpeakingSnapshot);

  const joined = voice.phase === "active";
  const joining = voice.phase === "joining";
  const busy = joining || voice.phase === "leaving";
  const memberOf = (userId: string) => members.find((member) => member.userId === userId);
  const nameOf = (userId: string) => (userId === viewerId ? "You" : (memberOf(userId)?.displayName ?? "Someone"));
  const avatarOf = (userId: string) => memberOf(userId)?.avatarUrl ?? null;

  // Before joining, quietly read who is in voice (so the pill can say "2 in voice").
  useEffect(() => {
    if (voice.phase !== "idle") return;
    controller.startPeeking();
    return () => controller.stopPeeking();
  }, [controller, voice.phase]);

  // The glow on each avatar follows that person's real audio level.
  useLevelGlow(bodyRef, levels, joined && expanded);

  // "Sam joined voice" / "Sam left voice" while you are in.
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(voice.participants.map((p) => p.userId));
    if (voice.phase !== "active" || !ids.has(viewerId)) {
      known.current = null; // not in yet, or the list has not caught up with us
      return;
    }
    const previous = known.current;
    known.current = ids;
    if (!previous) return; // the first list after joining: everyone "was already here"
    const name = (userId: string) => members.find((m) => m.userId === userId)?.displayName ?? "Someone";
    for (const id of ids) if (!previous.has(id)) toast({ title: `${name(id)} joined voice`, tone: "info" });
    for (const id of previous) if (!ids.has(id)) toast({ title: `${name(id)} left voice`, tone: "info" });
  }, [voice.phase, voice.participants, viewerId, members, toast]);

  if (availability === "no_accounts") return null;

  const onJoin = async (listenOnly: boolean) => {
    setExpanded(true);
    await controller.join({ listenOnly });
  };

  const unsupported = availability === "unsupported";
  const peekCount = peek?.length ?? null;
  const count = joined ? voice.participants.length : peekCount;
  const summary = SUMMARY[voice.summary];
  const micProblem = !joined && voice.mic.message && voice.mic.state !== "off" && voice.mic.state !== "on" && voice.mic.state !== "requesting";
  const hiddenGlobalPlayerGap = "bottom-[10.9rem] lg:bottom-[7.75rem]";

  /* ------------------------------------------------------------ collapsed */
  if (!expanded) {
    return (
      <div className={cn("fixed right-3 z-30 flex items-center gap-2 lg:right-8", hiddenGlobalPlayerGap)}>
        {joined ? (
          <IconButton
            label={voice.mic.muted ? "Unmute microphone" : "Mute microphone"}
            tone={voice.mic.muted ? "danger" : "glass"}
            size="md"
            aria-pressed={voice.mic.muted}
            onClick={() => controller.setMuted(!voice.mic.muted)}
            className={voice.listenOnly ? "hidden" : undefined}
          >
            {voice.mic.muted ? <MicOff className="size-5" aria-hidden="true" /> : <Mic className="size-5" aria-hidden="true" />}
          </IconButton>
        ) : null}
        <button
          type="button"
          onClick={() => {
            setExpanded(true);
            controller.refreshPeek();
          }}
          aria-expanded={false}
          aria-label={joined ? `Open voice panel. You are in voice with ${count ?? 0} people.` : "Open voice panel"}
          className="glass-strong sn-voice-rise inline-flex h-12 items-center gap-2.5 rounded-full pr-4 pl-3.5 text-sm font-semibold text-ink shadow-lg transition-transform hover:-translate-y-0.5"
        >
          <span className="relative flex">
            <AudioLines className="size-5 text-accent-text" aria-hidden="true" />
            {joined ? <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-success ring-2 ring-canvas" aria-hidden="true" /> : null}
          </span>
          {joined ? "In voice" : "Voice"}
          <span className="text-xs font-medium text-ink-muted">{count === null ? "" : count === 0 ? "nobody yet" : `${count} in voice`}</span>
        </button>
      </div>
    );
  }

  /* ------------------------------------------------------------- expanded */
  return (
    <section
      aria-label="Voice chat"
      className={cn(
        "glass-strong sn-voice-rise fixed right-3 z-30 flex max-h-[min(36rem,calc(100dvh-13rem))] w-[min(23rem,calc(100vw-1.5rem))] flex-col rounded-panel p-4 shadow-2xl lg:right-8",
        hiddenGlobalPlayerGap,
      )}
    >
      <div className="flex items-center gap-2">
        <AudioLines className="size-5 text-accent-text" aria-hidden="true" />
        <h2 className="font-display text-xl text-ink">Voice</h2>
        {joined ? <Badge tone={summary.tone}>{summary.label}</Badge> : joining ? <Badge tone="pending"><Loader2 className="size-3 animate-spin" aria-hidden="true" /> Joining…</Badge> : null}
        <span className="text-xs text-ink-muted">{count === null || count === 0 ? "" : `${count} in voice`}</span>
        <IconButton label="Collapse voice panel" size="sm" tone="ghost" className="ml-auto" aria-expanded onClick={() => setExpanded(false)}>
          <ChevronDown className="size-5" aria-hidden="true" />
        </IconButton>
      </div>

      <div ref={bodyRef} className="-mx-3 mt-3 min-h-0 flex-1 space-y-3 overflow-x-hidden overflow-y-auto px-3">
        {voice.error ? (
          <FormAlert tone={voice.error.kind === "not_set_up" ? "info" : "danger"}>
            {voice.error.message}{" "}
            <button type="button" className="font-semibold underline underline-offset-2" onClick={() => controller.dismissError()}>
              Dismiss
            </button>
          </FormAlert>
        ) : null}
        {voice.notice ? (
          <FormAlert tone="info">
            {voice.notice}{" "}
            <button type="button" className="font-semibold underline underline-offset-2" onClick={() => controller.dismissNotice()}>
              Dismiss
            </button>
          </FormAlert>
        ) : null}

        {unsupported ? (
          <FormAlert tone="info">This browser cannot do voice chat. Try a recent Chrome, Edge, Firefox or Safari.</FormAlert>
        ) : roomClosed ? (
          <FormAlert tone="info">This room is closed, so voice is off.</FormAlert>
        ) : !joined ? (
          <>
            <p className="text-sm leading-6 text-ink-muted">Talk with everyone in this room while the music plays. Your microphone stays off until you join.</p>
            <p className="flex items-start gap-2 text-xs leading-5 text-ink-faint">
              <Headphones className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              Use headphones, so the music does not echo into your microphone.
            </p>
            {peek && peek.length > 0 ? (
              <p className="text-sm text-ink-muted">
                In voice now: <span className="font-semibold text-ink">{peek.map((row) => (row.userId === viewerId ? "You" : nameOf(row.userId))).join(", ")}</span>
              </p>
            ) : null}
            {micProblem && voice.mic.message ? (
              <FormAlert tone="danger">
                <span className="font-semibold">{voice.mic.message.title}.</span> {voice.mic.message.hint}
              </FormAlert>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void onJoin(false)} disabled={busy}>
                <Mic className="size-4" aria-hidden="true" /> {voice.mic.state === "requesting" ? "Waiting for permission…" : joining ? "Joining…" : micProblem ? "Try the microphone again" : "Join voice"}
              </Button>
              <Button variant="secondary" onClick={() => void onJoin(true)} disabled={busy}>
                <Headphones className="size-4" aria-hidden="true" /> Join to listen
              </Button>
            </div>
          </>
        ) : (
          <>
            {voice.audioBlocked ? (
              <FormAlert tone="info">
                Your browser is holding back the sound.{" "}
                <button type="button" className="font-semibold underline underline-offset-2" onClick={() => controller.resumeAudio()}>
                  Tap to hear everyone
                </button>
              </FormAlert>
            ) : null}
            {voice.mic.message && voice.mic.state !== "on" ? (
              <FormAlert tone="danger">
                <span className="font-semibold">{voice.mic.message.title}.</span> {voice.mic.message.hint}
              </FormAlert>
            ) : null}

            <VoiceStage levels={levels} nameOf={nameOf} avatarOf={avatarOf} youId={viewerId} />

            <ul className="-my-2 flex gap-2 overflow-x-auto px-1 py-5" aria-label="People in voice">
              {voice.participants.map((participant) => (
                <VoiceTile
                  key={participant.userId}
                  participant={participant}
                  name={nameOf(participant.userId)}
                  avatarUrl={avatarOf(participant.userId)}
                  speaking={speaking.speaking.includes(participant.userId)}
                  relayAvailable={voice.relayAvailable}
                  onToggleMuteForMe={() => controller.setPersonMuted(participant.userId, !participant.mutedByMe)}
                  onRetry={() => controller.retryPeer(participant.userId)}
                />
              ))}
            </ul>

            {voice.summary === "failed" || voice.summary === "partial" ? (
              <p className="flex items-start gap-2 text-xs leading-5 text-ink-muted">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                {voice.relayAvailable
                  ? "Some connections could not be made even with a relay. Try again, or check the other person's network."
                  : "Some connections could not be made. Strict networks (some offices, schools and mobile carriers) need a relay server, which this site has not set up. Try again, or switch networks."}
              </p>
            ) : null}

            <VoiceControls
              voice={voice}
              onMute={(muted) => controller.setMuted(muted)}
              onSelectDevice={(deviceId) => controller.selectDevice(deviceId)}
              onEnableMic={() => controller.enableMic()}
              onVolume={(volume) => controller.setOutputVolume(volume)}
              onLeave={() => void controller.leave()}
            />
          </>
        )}
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {joined ? `In voice with ${Math.max(0, voice.participants.length - 1)} others. ${summary.label}.` : ""}
      </p>
    </section>
  );
}
