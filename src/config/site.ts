import { publicEnv } from "./env.public";

export const siteConfig = {
  name: "SONORA",
  tagline: "Listen together. Stay connected.",
  /** One honest sentence for search results and sharing cards. It names only what exists. */
  description:
    "Create listening rooms with friends, queue music from YouTube and Spotify, talk with voice chat, share your screen and message each other.",
  /** The brand colours (Arctic Night), used by the web manifest and sharing images. */
  colors: { background: "#080e13", surface: "#13202a", accent: "#6daec8", ink: "#eaf5fa" },
} as const;

const LOCAL_APP_URL = "http://localhost:3000";

/** Public base URL of the site, without a trailing slash. */
export function getAppUrl(): string {
  return publicEnv.NEXT_PUBLIC_APP_URL ?? LOCAL_APP_URL;
}
