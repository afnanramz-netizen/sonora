"use client";

import { useSearchParams } from "next/navigation";

import { parseSpotifyStatus } from "@/lib/music/spotify/status";

import { SearchHome, readInitialSearch } from "./search-home";

/**
 * Reads ?q=, ?type=, ?source= (and the ?spotify= note Spotify's sign-in leaves) once, as the
 * starting point. After that the search page owns its state and only writes the address, so it
 * is deliberately NOT keyed on the address: typing must never remount it.
 */
export function DiscoverQuery() {
  const params = useSearchParams();
  const spotifyStatus = parseSpotifyStatus(params.get("spotify"));
  return <SearchHome initial={readInitialSearch(params, spotifyStatus)} />;
}
