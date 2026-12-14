"use client";

import { EyeOff, Maximize, Mic, MicOff, Minimize, Play, Presentation, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { useRoomSessionStore } from "@/features/room-session/room-session-provider";
import { cn } from "@/lib/utils/cn";

import type { ViewerPhase } from "../engine/types";

/** The browser pieces that may or may not exist (Safari on iPhone can only make a <video> full screen). */
interface VideoWithWebkitFullscreen extends HTMLVideoElement {
  webkitEnterFullscreen?: () => void;
}

export interface StageVoice {
  readonly muted: boolean;
  readonly onToggle: () => void;
}

/**
 * The shared screen, large and dark, the way it is shown in a cinema: nothing is
 * drawn over the picture except a small presenter chip and a glass control dock
 * at its edges. It also shows the honest states: connecting, reconnecting, could
 * not connect, and "press to start" when the browser holds back the picture.
 *
 * Two ways to enlarge it, which are different things:
 * - Presentation layout ("theatre"): the picture fills the browser window. The
 *   room's YouTube window, if there is one, stays visible ABOVE it (YouTube only
 *   allows its player while it is visible).
 * - Full screen: the browser's own full screen. Nothing else is visible then, so
 *   the room's YouTube video pauses until it ends.
 */
export function ScreenStage({
  stream,
  phase,
  attempts,
  presenterName,
  presenterHue,
  presenterAvatar,
  surfaceText,
  theatre,
  onTheatre,
  onStopWatching,
  onRetry,
  voice,
}: {
  stream: MediaStream | null;
  phase: ViewerPhase;
  attempts: number;
  presenterName: string;
  presenterHue: number;
  presenterAvatar: string | null;
  surfaceText: string;
  theatre: boolean;
  onTheatre: (on: boolean) => void;
  onStopWatching: () => void;
  onRetry: () => void;
  /** In voice? Then the dock carries the microphone button, so it is never out of reach. */
  voice: StageVoice | null;
}) {
  const store = useRoomSessionStore();
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<VideoWithWebkitFullscreen>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [needsTap, setNeedsTap] = useState(false);
  const [canFullscreen, setCanFullscreen] = useState(false);

  // Hand the picture to the <video>. It is muted (a share carries no sound), so browsers let it start by itself.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = stream;
    if (!stream) return;
    video.play().then(
      () => setNeedsTap(false),
      () => setNeedsTap(true),
    );
    // `theatre` is a dependency because entering or leaving it puts the picture in a new <video> element.
  }, [stream, theatre]);

  // Full screen: the browser's own, or (iPhone) the <video>'s. While it lasts, the room's YouTube video stands down.
  useEffect(() => {
    const stage = stageRef.current;
    const video = videoRef.current;
    setCanFullscreen(Boolean(document.fullscreenEnabled || video?.webkitEnterFullscreen));
    const onChange = () => {
      const active = document.fullscreenElement === stage;
      setFullscreen(active);
      store.setCover({ fullscreen: active });
    };
    const onIosBegin = () => {
      setFullscreen(true);
      store.setCover({ fullscreen: true });
    };
    const onIosEnd = () => {
      setFullscreen(false);
      store.setCover({ fullscreen: false });
    };
    document.addEventListener("fullscreenchange", onChange);
    video?.addEventListener("webkitbeginfullscreen", onIosBegin);
    video?.addEventListener("webkitendfullscreen", onIosEnd);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      video?.removeEventListener("webkitbeginfullscreen", onIosBegin);
      video?.removeEventListener("webkitendfullscreen", onIosEnd);
      if (document.fullscreenElement === stage) void document.exitFullscreen().catch(() => {});
      store.setCover({ fullscreen: false });
    };
  }, [store, theatre]);

  // Presentation layout: the page behind it does not scroll, and Escape leaves it.
  useEffect(() => {
    if (!theatre) return;
    const previous = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.fullscreenElement) onTheatre(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.documentElement.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [theatre, onTheatre]);

  async function toggleFullscreen() {
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
      return;
    }
    const stage = stageRef.current;
    if (stage?.requestFullscreen) {
      await stage.requestFullscreen().catch(() => {});
      return;
    }
    videoRef.current?.webkitEnterFullscreen?.(); // iPhone: only a video can be made full screen
  }

  const live = phase === "connected";
  const waiting = phase === "connecting" || phase === "reconnecting";

  const stage = (
    <div
      ref={stageRef}
      className={cn(
        // (`relative` and `fixed` must never both be present: `relative` wins in the stylesheet.)
        "sn-screen-canvas group overflow-hidden",
        theatre ? "fixed inset-0 z-[55]" : "relative aspect-video min-h-[14rem] w-full rounded-card ring-1 ring-white/10",
      )}
    >
      <video ref={videoRef} muted playsInline autoPlay className={cn("size-full bg-black object-contain transition-opacity duration-300", live ? "opacity-100" : "opacity-0")} aria-label={`${presenterName}'s shared screen`} />

      {/* The presenter, top left. */}
      <div className="pointer-events-none absolute top-3 left-3 flex max-w-[calc(100%-1.5rem)] items-center gap-2 rounded-full bg-black/55 py-1 pr-3 pl-1 text-white backdrop-blur">
        <Avatar name={presenterName} hue={presenterHue} src={presenterAvatar} size="xs" />
        <span className="min-w-0 truncate text-xs font-semibold">{presenterName}</span>
        <span className="hidden truncate text-xs text-white/70 sm:inline">is sharing {surfaceText}</span>
        {live ? (
          <Badge tone="live" onMedia>
            <span className="size-1.5 rounded-full bg-[#ff6b7a]" aria-hidden="true" /> Live
          </Badge>
        ) : null}
      </div>

      {/* The states that are not the picture. */}
      {waiting ? (
        <div role="status" className="sn-voice-rise absolute inset-0 flex flex-col items-center justify-center gap-3 text-center text-white">
          <div className="sn-screen-ring" aria-hidden="true" />
          <p className="text-sm font-semibold">{phase === "connecting" ? `Connecting to ${presenterName}'s screen…` : "Reconnecting…"}</p>
          {phase === "reconnecting" && attempts > 0 ? <p className="text-xs text-white/60">Try {attempts} of 5. The picture will return by itself.</p> : null}
        </div>
      ) : null}

      {phase === "failed" ? (
        <div role="alert" className="sn-voice-rise absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center text-white">
          <p className="text-base font-semibold">Couldn&apos;t connect to the shared screen</p>
          <p className="max-w-sm text-sm text-white/70">The presenter&apos;s network or yours may be blocking it. You can try again.</p>
          <Button size="sm" onClick={onRetry}>
            <RefreshCw className="size-4" aria-hidden="true" /> Try again
          </Button>
        </div>
      ) : null}

      {live && needsTap ? (
        <button type="button" onClick={() => void videoRef.current?.play().then(() => setNeedsTap(false), () => {})} className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60 text-white">
          <Play className="size-10" aria-hidden="true" />
          <span className="text-sm font-semibold">Tap to start the picture</span>
        </button>
      ) : null}

      {/* The control dock. */}
      <div className="absolute inset-x-0 bottom-3 flex justify-center px-3">
        <div role="toolbar" aria-label="Shared screen controls" className="sn-screen-dock flex items-center gap-1 rounded-full p-1">
          {voice ? (
            <IconButton label={voice.muted ? "Unmute microphone" : "Mute microphone"} size="md" tone={voice.muted ? "danger" : "glass"} aria-pressed={voice.muted} onClick={voice.onToggle}>
              {voice.muted ? <MicOff className="size-4" aria-hidden="true" /> : <Mic className="size-4" aria-hidden="true" />}
            </IconButton>
          ) : null}
          <IconButton label={theatre ? "Leave presentation layout" : "Presentation layout"} size="md" tone="glass" aria-pressed={theatre} onClick={() => onTheatre(!theatre)}>
            <Presentation className="size-4" aria-hidden="true" />
          </IconButton>
          {canFullscreen ? (
            <IconButton label={fullscreen ? "Exit full screen" : "Full screen"} size="md" tone="glass" aria-pressed={fullscreen} onClick={() => void toggleFullscreen()}>
              {fullscreen ? <Minimize className="size-4" aria-hidden="true" /> : <Maximize className="size-4" aria-hidden="true" />}
            </IconButton>
          ) : null}
          <IconButton label="Stop watching" size="md" tone="glass" onClick={onStopWatching}>
            <EyeOff className="size-4" aria-hidden="true" />
          </IconButton>
        </div>
      </div>
    </div>
  );

  // The glass card around the stage blurs what is behind it, and in a browser that makes the card the
  // frame of reference for anything "fixed" inside it. So in presentation layout the stage is drawn
  // directly on the page instead, where "fill the window" means the window.
  return theatre ? createPortal(stage, document.body) : stage;
}
