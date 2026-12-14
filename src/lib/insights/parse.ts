import { z } from "zod";

import { avatarPublicUrl } from "@/lib/profiles/profile";

import { isIsoDay } from "./ranges";
import type { ListeningSummary } from "./types";

const day = z.string().refine(isIsoDay);
const count = z.coerce.number().int().min(0);

const summarySchema = z.object({
  from: day,
  to: day,
  time_zone: z.string().min(1).max(64),
  today: day,
  first_day: day.nullable(),
  totals: z.object({
    seconds: count,
    verified_seconds: count,
    reported_seconds: count,
    shared_seconds: count,
    night_seconds: count,
    sessions: count,
    active_days: count,
  }),
  previous: z.object({ from: day, to: day, seconds: count }),
  days: z.array(z.object({ day, seconds: count })).max(366),
  streak: z.object({ current: count, longest: count }),
  top_tracks: z.array(z.object({ provider: z.enum(["youtube", "spotify"]), id: z.string().min(1).max(32), seconds: count })).max(20),
  companions: z
    .array(z.object({ id: z.string().uuid(), username: z.string().min(1).max(40), display_name: z.string().min(1).max(80), avatar_path: z.string().nullable(), seconds: count }))
    .max(10),
});

/** What get_listening_summary returns, checked and turned into what the screens use. Anything that does not fit is null. */
export function parseSummary(raw: unknown, supabaseUrl: string): ListeningSummary | null {
  const parsed = summarySchema.safeParse(raw);
  if (!parsed.success) return null;
  const row = parsed.data;
  return {
    from: row.from,
    to: row.to,
    timeZone: row.time_zone,
    today: row.today,
    firstDay: row.first_day,
    totals: {
      seconds: row.totals.seconds,
      verifiedSeconds: row.totals.verified_seconds,
      reportedSeconds: row.totals.reported_seconds,
      sharedSeconds: row.totals.shared_seconds,
      nightSeconds: row.totals.night_seconds,
      sessions: row.totals.sessions,
      activeDays: row.totals.active_days,
    },
    previous: row.previous,
    days: row.days,
    streak: row.streak,
    topTracks: row.top_tracks,
    companions: row.companions.map((entry) => ({
      id: entry.id,
      username: entry.username,
      displayName: entry.display_name,
      avatarUrl: avatarPublicUrl(supabaseUrl, entry.avatar_path),
      seconds: entry.seconds,
    })),
  };
}

/** The song id inside a Spotify link such as "spotify:track:4uLU6hMCjMI75M1A2tKUQC". Null for anything else. */
export function spotifyTrackIdFromUri(uri: unknown): string | null {
  if (typeof uri !== "string") return null;
  const match = /^spotify:track:([A-Za-z0-9]{22})$/.exec(uri);
  return match ? match[1]! : null;
}
