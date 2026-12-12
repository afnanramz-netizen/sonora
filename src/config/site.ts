import { publicEnv } from "./env.public";

export const siteConfig = {
  name: "SONORA",
  tagline: "Listen together. Stay connected.",
  description:
    "A social platform for listening together with friends. In development.",
} as const;

const LOCAL_APP_URL = "http://localhost:3000";

/** Public base URL of the site, without a trailing slash. */
export function getAppUrl(): string {
  return publicEnv.NEXT_PUBLIC_APP_URL ?? LOCAL_APP_URL;
}
