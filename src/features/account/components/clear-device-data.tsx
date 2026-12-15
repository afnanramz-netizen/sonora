"use client";

import { useEffect } from "react";

/** Prefixes of the things SONORA keeps on a device that belong to a person, not to the device (see the Cookies page). */
const PERSONAL_KEY_PREFIXES = ["sonora:queue:", "sonora:recent-searches", "sonora-recent-emoji", "sonora-demo-settings", "sonora-demo-room"] as const;

/** Removes a deleted account's leftovers from this browser. Renders nothing. */
export function ClearDeviceData() {
  useEffect(() => {
    try {
      for (const key of Object.keys(window.localStorage)) {
        if (PERSONAL_KEY_PREFIXES.some((prefix) => key.startsWith(prefix))) window.localStorage.removeItem(key);
      }
    } catch {
      // Storage may be blocked; there is then nothing of ours to remove.
    }
  }, []);
  return null;
}
