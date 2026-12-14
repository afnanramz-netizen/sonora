/** The sections of the Settings page. Kept out of the page's client component so the server can read a link such as /settings?tab=notifications. */
export type SettingsTab = "account" | "appearance" | "notifications" | "audio" | "privacy" | "profile";

/** The tab named in a link; anything else opens Account. */
export function parseSettingsTab(value: string | null | undefined): SettingsTab {
  return value === "appearance" || value === "notifications" || value === "audio" || value === "privacy" || value === "profile" ? value : "account";
}
