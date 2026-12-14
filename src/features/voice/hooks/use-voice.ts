"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import { useLiveConfig } from "@/features/live-rooms/hooks/live-config";

import { VoiceController, type VoiceControllerOverrides } from "../voice-controller";

/**
 * One voice controller for the room page. It makes nothing heavy until Join is
 * pressed, and when the page goes away (leaving the room, or Next.js hiding the
 * page you navigated from) it leaves voice, stops the microphone and closes every
 * connection. Key the component that calls this by room id.
 */
export function useVoice(roomId: string, userId: string, overrides?: VoiceControllerOverrides) {
  const config = useLiveConfig();
  const [controller] = useState(() => new VoiceController(config, roomId, userId, overrides));

  useEffect(() => {
    controller.activate();
    return () => controller.dispose();
  }, [controller]);

  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getServerSnapshot);
  return { controller, snapshot };
}
