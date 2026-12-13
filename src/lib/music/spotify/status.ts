/**
 * The result of a Spotify sign-in attempt, carried back to the room page as a
 * short `?spotify=` value, and the plain sentences the page shows for it.
 */
export const SPOTIFY_STATUSES = ["connected", "denied", "error", "not_configured"] as const;
export type SpotifyStatus = (typeof SPOTIFY_STATUSES)[number];

export function parseSpotifyStatus(value: unknown): SpotifyStatus | null {
  return typeof value === "string" && (SPOTIFY_STATUSES as readonly string[]).includes(value)
    ? (value as SpotifyStatus)
    : null;
}

/** Adds ?spotify=<status> to a same-site path, keeping anything already there. */
export function withSpotifyStatus(path: string, status: SpotifyStatus): string {
  const url = new URL(path, "https://sonora.invalid");
  url.searchParams.set("spotify", status);
  return `${url.pathname}${url.search}${url.hash}`;
}

export function spotifyStatusMessage(status: SpotifyStatus): { tone: "success" | "info" | "error"; text: string } {
  switch (status) {
    case "connected":
      return { tone: "success", text: "Spotify is connected. You can now play tracks from this room on your own Spotify account." };
    case "denied":
      return { tone: "info", text: "Spotify was not connected: you chose not to allow access. You can still open any track in Spotify." };
    case "not_configured":
      return { tone: "error", text: "Spotify is not set up on this server yet, so it cannot be connected." };
    case "error":
      return {
        tone: "error",
        text: "Spotify could not be connected. If the app is still in Spotify's personal tier, your Spotify account must be on its tester list. Try again, or open tracks in Spotify directly.",
      };
  }
}
