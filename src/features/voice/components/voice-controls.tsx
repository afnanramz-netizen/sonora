"use client";

import { Mic, MicOff, PhoneOff, Video, VideoOff, Volume1, Volume2, VolumeX } from "lucide-react";

import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Slider } from "@/components/ui/slider";

import type { VoiceSnapshot } from "../engine/types";

/** The buttons you use while in voice: mute, choose a microphone, volume, leave. */
export function VoiceControls({
  voice,
  onMute,
  onSelectDevice,
  onEnableMic,
  onVolume,
  onLeave,
  onCamera,
}: {
  voice: VoiceSnapshot;
  onMute: (muted: boolean) => void;
  onSelectDevice: (deviceId: string) => void;
  onEnableMic: () => void;
  onVolume: (volume: number) => void;
  onLeave: () => void;
  onCamera: (on: boolean) => void;
}) {
  const { mic, listenOnly, outputVolume } = voice;
  const VolumeIcon = outputVolume === 0 ? VolumeX : outputVolume < 0.5 ? Volume1 : Volume2;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {listenOnly ? (
          <Button size="sm" onClick={onEnableMic} disabled={mic.state === "requesting"}>
            <Mic className="size-4" aria-hidden="true" /> {mic.state === "requesting" ? "Waiting for permission…" : "Turn on microphone"}
          </Button>
        ) : (
          <IconButton
            label={mic.muted ? "Unmute microphone" : "Mute microphone"}
            tone={mic.muted ? "danger" : "primary"}
            size="md"
            aria-pressed={mic.muted}
            onClick={() => onMute(!mic.muted)}
          >
            {mic.muted ? <MicOff className="size-5" aria-hidden="true" /> : <Mic className="size-5" aria-hidden="true" />}
          </IconButton>
        )}
        {!listenOnly ? <span className="text-xs font-medium text-ink-muted">{mic.muted ? "You are muted" : "You are live"}</span> : <span className="text-xs text-ink-muted">Listening only</span>}
        <Button size="sm" variant={voice.camera.state === "on" ? "primary" : "secondary"} disabled={voice.camera.state === "starting"} onClick={() => onCamera(voice.camera.state !== "on")}>
          {voice.camera.state === "on" ? <Video className="size-4" aria-hidden="true" /> : <VideoOff className="size-4" aria-hidden="true" />}
          {voice.camera.state === "on" ? "Turn camera off" : voice.camera.state === "starting" ? "Starting camera…" : "Turn camera on"}
        </Button>
        <Button size="sm" variant="danger" className="ml-auto" onClick={onLeave}>
          <PhoneOff className="size-4" aria-hidden="true" /> Leave voice
        </Button>
      </div>

      {voice.camera.message ? (
        <p role="alert" className="text-xs leading-5 text-danger">
          <span className="font-semibold">{voice.camera.message.title}.</span> {voice.camera.message.hint}
        </p>
      ) : null}

      {mic.devices.length > 1 && !listenOnly ? (
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-ink-muted">Microphone</span>
          <select
            value={mic.deviceId ?? ""}
            onChange={(event) => onSelectDevice(event.target.value)}
            className="glass field-edge h-10 w-full rounded-control px-3 text-sm text-ink outline-none focus-visible:border-accent focus-visible:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_25%,transparent)]"
          >
            {mic.deviceId === null || !mic.devices.some((d) => d.id === mic.deviceId) ? <option value="">Current microphone</option> : null}
            {mic.devices.map((device) => (
              <option key={device.id} value={device.id}>
                {device.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <div className="flex items-center gap-2">
        <VolumeIcon className="size-4 shrink-0 text-ink-muted" aria-hidden="true" />
        <div className="flex-1">
          <Slider label="Voice volume" value={Math.round(outputVolume * 100)} max={100} onChange={(value) => onVolume(value / 100)} valueText={`${Math.round(outputVolume * 100)} percent`} />
        </div>
      </div>
    </div>
  );
}
