"use client";

import { useLocalStorageState } from "@/hooks/use-local-storage";

/**
 * Preferences you can flip on the Settings page. They are saved in this
 * browser (localStorage) so they survive a reload, but they do not change
 * anything yet: they are never sent to the account, there is no email sending and no real audio engine.
 * The theme is handled separately by the ThemeProvider.
 */
export interface DemoSettings {
  notifyFriendRequests: boolean;
  notifyRoomInvites: boolean;
  notifyFriendActivity: boolean;
  notifyProductNews: boolean;
  autoplayOnJoin: boolean;
  normalizeVolume: boolean;
  crossfade: boolean;
  audioQuality: "standard" | "high";
  profileVisibility: "everyone" | "friends" | "private";
  showActivityStatus: boolean;
  allowInvitesFrom: "everyone" | "friends";
  showListeningHistory: boolean;
}

export const defaultSettings: DemoSettings = {
  notifyFriendRequests: true,
  notifyRoomInvites: true,
  notifyFriendActivity: false,
  notifyProductNews: false,
  autoplayOnJoin: true,
  normalizeVolume: true,
  crossfade: false,
  audioQuality: "high",
  profileVisibility: "friends",
  showActivityStatus: true,
  allowInvitesFrom: "friends",
  showListeningHistory: false,
};

export const SETTINGS_KEY = "sonora-demo-settings";

const booleanKeys = [
  "notifyFriendRequests",
  "notifyRoomInvites",
  "notifyFriendActivity",
  "notifyProductNews",
  "autoplayOnJoin",
  "normalizeVolume",
  "crossfade",
  "showActivityStatus",
  "showListeningHistory",
] as const;

export function isDemoSettings(value: unknown): value is DemoSettings {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    booleanKeys.every((key) => typeof record[key] === "boolean") &&
    (record.audioQuality === "standard" || record.audioQuality === "high") &&
    ["everyone", "friends", "private"].includes(String(record.profileVisibility)) &&
    ["everyone", "friends"].includes(String(record.allowInvitesFrom))
  );
}

export function useDemoSettings() {
  const [settings, setSettings] = useLocalStorageState(SETTINGS_KEY, defaultSettings, isDemoSettings);
  const update = <K extends keyof DemoSettings>(key: K, value: DemoSettings[K]) =>
    setSettings({ ...settings, [key]: value });
  return { settings, update, reset: () => setSettings(defaultSettings) };
}
