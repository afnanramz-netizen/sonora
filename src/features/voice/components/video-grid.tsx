"use client";

import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils/cn";

import type { VoiceParticipantView } from "../engine/types";

/** One person's camera. Always silent here: their voice is played by the voice output. */
function CameraTile({ stream, name, mirrored }: { stream: MediaStream; name: string; mirrored: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.srcObject = stream;
    void video.play?.().catch(() => {
      // The browser holds it until the page is touched; autoPlay takes over then.
    });
    return () => {
      video.srcObject = null;
    };
  }, [stream]);

  return (
    <li className="relative overflow-hidden rounded-control bg-black ring-1 ring-white/10">
      <video ref={ref} autoPlay playsInline muted aria-label={`${name}'s camera`} className={cn("aspect-video w-full object-cover", mirrored && "-scale-x-100")} />
      <span className="absolute bottom-1 left-1 max-w-[90%] truncate rounded-full bg-black/65 px-2 py-0.5 text-xs font-semibold text-white">{name}</span>
    </li>
  );
}

/** Everyone in the call whose camera is on. Nothing is shown when no camera is. */
export function VideoGrid({ participants, nameOf }: { participants: readonly VoiceParticipantView[]; nameOf: (userId: string) => string }) {
  const seen = participants.filter((participant) => participant.video !== null);
  if (seen.length === 0) return null;
  return (
    <ul aria-label="Video call" className={cn("grid gap-2", seen.length === 1 ? "grid-cols-1 sm:max-w-md" : "grid-cols-2", seen.length > 4 && "lg:grid-cols-3")}>
      {seen.map((participant) => (
        <CameraTile key={participant.userId} stream={participant.video!} name={nameOf(participant.userId)} mirrored={participant.isMe} />
      ))}
    </ul>
  );
}
