"use client";

import { useSyncExternalStore } from "react";

import type { ScreenController } from "../screen-controller";

/**
 * Reads a screen controller's state. The controller itself is made and kept by the
 * room session in the app shell (src/features/room-session), so a share keeps
 * running when the person moves between pages; this hook only listens to it.
 */
export function useScreenSnapshot(controller: ScreenController) {
  return useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getServerSnapshot);
}
