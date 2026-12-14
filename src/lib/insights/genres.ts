import type { GenreReport, GenreShare, GenreStatus } from "./types";

/** One song the person listened to, with the artists Spotify lists for it. */
export interface SongForGenres {
  seconds: number;
  artistIds: readonly string[];
}

const MAX_GENRES = 8;

/**
 * Which genres the person's Spotify listening touched, by seconds. A song counts
 * fully for every genre of its artists (a song by an artist tagged "indie" and
 * "pop" adds its time to both), so the bars show reach, not a split that adds up
 * to 100%. A song whose artists have no genres is simply not covered, and the
 * report says how much was. Nothing is guessed.
 */
export function computeGenreReport(songs: readonly SongForGenres[], genresByArtist: ReadonlyMap<string, readonly string[]>): Pick<GenreReport, "genres" | "coveredSongs" | "songs" | "coveredSeconds" | "totalSeconds"> {
  const seconds = new Map<string, number>();
  let coveredSongs = 0;
  let coveredSeconds = 0;
  let totalSeconds = 0;

  for (const song of songs) {
    totalSeconds += song.seconds;
    const genres = new Set<string>();
    for (const artist of song.artistIds) for (const genre of genresByArtist.get(artist) ?? []) genres.add(genre.trim().toLowerCase());
    genres.delete("");
    if (genres.size === 0) continue;
    coveredSongs += 1;
    coveredSeconds += song.seconds;
    for (const genre of genres) seconds.set(genre, (seconds.get(genre) ?? 0) + song.seconds);
  }

  const shares: GenreShare[] = [...seconds.entries()]
    .map(([genre, total]) => ({ genre, seconds: total }))
    .sort((a, b) => b.seconds - a.seconds || a.genre.localeCompare(b.genre))
    .slice(0, MAX_GENRES);

  return { genres: shares, coveredSongs, songs: songs.length, coveredSeconds, totalSeconds };
}

export function genreMessage(status: Exclude<GenreStatus, "ok">): string | null {
  switch (status) {
    case "empty":
      return null;
    case "not_connected":
      return "Connect your Spotify account to see the genres of the songs you listened to.";
    case "reconnect":
      return "Your Spotify connection has ended. Connect Spotify again to see genres.";
    case "not_allowed":
      return "Spotify did not allow this lookup. The account may not be on the app's tester list.";
    case "rate_limited":
      return "Spotify asked SONORA to slow down. Try again in a moment.";
    case "unavailable":
      return "Spotify did not answer. Try again in a moment.";
  }
}
