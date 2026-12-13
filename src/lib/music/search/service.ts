/**
 * Runs one search against one source and always answers with a page (never
 * throws for an expected situation). The route supplies the pieces that need
 * cookies or environment variables, so this file stays easy to test.
 */
import { searchSonora } from "@/lib/music/providers/sonora/search";
import { searchSpotify } from "@/lib/music/providers/spotify/search";
import { searchYouTube } from "@/lib/music/providers/youtube/search";
import type { FetchLike } from "@/lib/music/spotify/api";

import type { SearchRequest } from "./query";
import { emptyPage, type ProviderSearchPage } from "./types";
import type { TtlCache } from "./rate-limit";

/** What the route could find out about the member's Spotify access. */
export type SpotifyAccess =
  | { readonly kind: "ok"; readonly accessToken: string }
  | { readonly kind: "not_configured" }
  | { readonly kind: "not_connected" }
  | { readonly kind: "reconnect" }
  | { readonly kind: "unavailable" };

export interface SearchDeps {
  /** Called only when the request is for Spotify. */
  readonly spotifyAccess: () => Promise<SpotifyAccess>;
  /** null when no key is set. */
  readonly youtubeApiKey: string | null;
  readonly fetchImpl?: FetchLike;
  readonly youtubeCache?: TtlCache<ProviderSearchPage>;
  readonly nowMs?: number;
}

export async function searchProvider(request: SearchRequest, deps: SearchDeps): Promise<ProviderSearchPage> {
  const { q, type, cursor } = request;

  switch (request.source) {
    case "sonora":
      return searchSonora(type);

    case "spotify": {
      const access = await deps.spotifyAccess();
      switch (access.kind) {
        case "not_configured":
          return emptyPage("spotify", type, "not_configured", "Spotify is not set up on this server yet.");
        case "not_connected":
          return emptyPage("spotify", type, "not_connected", "Connect your Spotify account to search Spotify's catalogue.");
        case "reconnect":
          return emptyPage("spotify", type, "reconnect", "Your Spotify connection has ended. Connect Spotify again to search it.");
        case "unavailable":
          return emptyPage("spotify", type, "unavailable", "Spotify did not answer. Try again in a moment.");
        case "ok":
          return searchSpotify({ accessToken: access.accessToken, type, q, cursor }, deps.fetchImpl);
      }
      break;
    }

    case "youtube": {
      // YouTube has no artists or albums, whatever the server's settings are.
      if (type === "artist" || type === "album") {
        return searchYouTube({ apiKey: deps.youtubeApiKey ?? "", type, q, cursor });
      }
      if (!deps.youtubeApiKey) {
        return emptyPage(
          "youtube",
          type,
          "not_configured",
          "YouTube search is not switched on yet. It needs a YouTube Data API key on the server.",
        );
      }
      return searchYouTube(
        { apiKey: deps.youtubeApiKey, type, q, cursor },
        { fetchImpl: deps.fetchImpl, cache: deps.youtubeCache, nowMs: deps.nowMs },
      );
    }
  }
}
