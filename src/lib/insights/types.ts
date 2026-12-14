/** One day of listening. `day` is "YYYY-MM-DD" in the person's own time zone. */
export interface DaySeconds {
  day: string;
  seconds: number;
}

export interface TopTrack {
  provider: "youtube" | "spotify";
  id: string;
  seconds: number;
}

export interface Companion {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  seconds: number;
}

/** What the database says about a person's own listening between two dates. */
export interface ListeningSummary {
  from: string;
  to: string;
  timeZone: string;
  today: string;
  /** The first day anything was ever recorded, or null if nothing was. */
  firstDay: string | null;
  totals: {
    seconds: number;
    /** YouTube rooms: the room's own state said the music was playing. */
    verifiedSeconds: number;
    /** Spotify rooms: only the player said so. */
    reportedSeconds: number;
    sharedSeconds: number;
    nightSeconds: number;
    sessions: number;
    activeDays: number;
  };
  previous: { from: string; to: string; seconds: number };
  days: DaySeconds[];
  streak: { current: number; longest: number };
  topTracks: TopTrack[];
  companions: Companion[];
}

/** The ranges the page offers; "custom" is any dates in the address. */
export const RANGE_PRESETS = ["7d", "30d", "month", "lastmonth", "year"] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number] | "custom";

export interface InsightsRange {
  preset: RangePreset;
  from: string;
  to: string;
}

/** Why genres could not be drawn. */
export type GenreStatus = "ok" | "empty" | "not_connected" | "reconnect" | "not_allowed" | "rate_limited" | "unavailable";

export interface GenreShare {
  genre: string;
  seconds: number;
}

export interface GenreReport {
  status: GenreStatus;
  message: string | null;
  genres: GenreShare[];
  /** How many of the listened Spotify songs have a genre. */
  coveredSongs: number;
  songs: number;
  coveredSeconds: number;
  totalSeconds: number;
}
