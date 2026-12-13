"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { LiveConfig } from "./live-client";

/**
 * The public address and publishable key the browser needs to join live
 * channels. Both are meant to be public (the key only identifies the project;
 * what a visitor may do is decided by Row Level Security). Null when accounts
 * are not set up, in which case pages simply check for changes on a timer.
 */
const LiveConfigContext = createContext<LiveConfig | null>(null);

export function LiveConfigProvider({ config, children }: { config: LiveConfig | null; children: ReactNode }) {
  return <LiveConfigContext value={config}>{children}</LiveConfigContext>;
}

export function useLiveConfig(): LiveConfig | null {
  return useContext(LiveConfigContext);
}
