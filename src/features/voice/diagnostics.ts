import type { VoiceControllerSnapshot } from "./voice-controller";

/** Counts and states of voice, for error reports (see src/lib/observability/diagnostics.ts). No names, no ids, no content. */
export function voiceReading(snapshot: VoiceControllerSnapshot): Record<string, number | boolean | string> {
  const voice = snapshot.voice;
  return {
    phase: voice.phase,
    summary: voice.summary,
    people: voice.participants.length,
    relay: voice.relayAvailable,
    error: voice.error?.kind ?? "none",
    mic: voice.mic.state,
    blocked: voice.audioBlocked,
    availability: snapshot.availability,
  };
}
