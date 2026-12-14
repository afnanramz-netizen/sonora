"use client";

import { useSyncExternalStore } from "react";

import type { VoiceController } from "../voice-controller";

/**
 * Reads a voice controller's state. The controller itself is made and kept by
 * the room session in the app shell (src/features/room-session), so voice
 * survives the person moving between pages; this hook only listens to it.
 */
export function useVoiceSnapshot(controller: VoiceController) {
  return useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getServerSnapshot);
}
