import type { NextRequest } from "next/server";

import { genreMessage, computeGenreReport } from "@/lib/insights/genres";
import { rangeQuerySchema } from "@/lib/insights/schemas";
import { daysBetween, MAX_RANGE_DAYS } from "@/lib/insights/ranges";
import type { GenreReport, GenreStatus } from "@/lib/insights/types";
import { lookupSpotifyArtists } from "@/lib/music/providers/spotify/catalog";
import { lookupSpotifyTracks } from "@/lib/music/providers/spotify/lookup";
import { guardLibraryRequest, resolveSpotifyAccess } from "@/lib/music/search/route-guard";
import type { SpotifyCookie } from "@/lib/music/spotify/cookies";
import { respond } from "@/lib/music/spotify/route-guard";
import { socialFailure } from "@/lib/social/failures";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, ok } from "@/lib/utils/result";

/**
 * GET /api/v1/insights/genres?from=YYYY-MM-DD&to=YYYY-MM-DD
 *
 * The genres of the Spotify songs the person listened to most in a range. Order
 * of work: the usual library guard (set up, same site, signed in), the range, the
 * person's OWN most-listened Spotify songs from the database, then Spotify asked
 * NOW with the person's own connection for those songs and their artists. Nothing
 * from Spotify is stored; genres are not saved anywhere, so nobody can plant one.
 * Only songs the person really listened to (the database's record) are asked about.
 */
export async function GET(request: NextRequest) {
  const guard = await guardLibraryRequest(request);
  if (!guard.ok) return guard.response;

  const range = rangeQuerySchema.safeParse({ from: request.nextUrl.searchParams.get("from"), to: request.nextUrl.searchParams.get("to") });
  if (!range.success || range.data.from > range.data.to || daysBetween(range.data.from, range.data.to) > MAX_RANGE_DAYS) {
    return respond(fail("validation_failed", "That date range was not understood."));
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_listening_top_tracks", { p_from: range.data.from, p_to: range.data.to, p_limit: 40 });
  if (error) return respond(socialFailure(error, "Your genres could not be read. Try again in a moment."));

  const rows = (Array.isArray(data) ? data : []).flatMap((row: unknown) => {
    if (typeof row !== "object" || row === null) return [];
    const entry = row as { track_id?: unknown; seconds?: unknown };
    return typeof entry.track_id === "string" && /^[A-Za-z0-9]{22}$/.test(entry.track_id) && typeof entry.seconds === "number" ? [{ id: entry.track_id, seconds: entry.seconds }] : [];
  });

  const report = (status: GenreStatus, parts: Partial<GenreReport> = {}): GenreReport => ({
    status,
    message: status === "ok" ? null : genreMessage(status),
    genres: [],
    coveredSongs: 0,
    songs: rows.length,
    coveredSeconds: 0,
    totalSeconds: rows.reduce((sum, row) => sum + row.seconds, 0),
    ...parts,
  });

  if (rows.length === 0) return respond(ok(report("empty")));

  const resolved = await resolveSpotifyAccess(request, guard.user);
  const cookie: SpotifyCookie | undefined = resolved.cookie;
  if (resolved.access.kind !== "ok") {
    const status: GenreStatus = resolved.access.kind === "not_configured" ? "unavailable" : resolved.access.kind;
    return respond(ok(report(status)), cookie);
  }
  const token = resolved.access.accessToken;

  const tracks = await lookupSpotifyTracks(token, rows.map((row) => row.id));
  const artistsOfSong = new Map<string, string[]>();
  const artistIds = new Set<string>();
  let blocked: GenreStatus | null = null;
  for (const row of rows) {
    const outcome = tracks.get(row.id);
    if (!outcome) continue;
    if (outcome.status !== "ok") {
      if (outcome.status === "rate_limited" || outcome.status === "reconnect" || outcome.status === "not_allowed") blocked = outcome.status;
      continue;
    }
    const meta = outcome.track.providerMeta;
    const ids = meta.provider === "spotify" ? meta.artistIds.filter((id) => /^[A-Za-z0-9]{22}$/.test(id)) : [];
    artistsOfSong.set(row.id, ids);
    for (const id of ids) artistIds.add(id);
  }
  if (artistsOfSong.size === 0 && blocked) return respond(ok(report(blocked)), cookie);

  const genresByArtist = new Map<string, string[]>();
  if (artistIds.size > 0) {
    const artists = await lookupSpotifyArtists(token, [...artistIds].slice(0, 80));
    for (const [id, outcome] of artists) {
      if (outcome.status === "ok") genresByArtist.set(id, [...outcome.value.genres]);
      else if (outcome.status === "rate_limited") blocked = "rate_limited";
    }
  }

  const computed = computeGenreReport(
    rows.map((row) => ({ seconds: row.seconds, artistIds: artistsOfSong.get(row.id) ?? [] })),
    genresByArtist,
  );
  if (computed.genres.length === 0 && blocked) return respond(ok(report(blocked)), cookie);
  return respond(ok({ status: "ok", message: null, ...computed } satisfies GenreReport), cookie);
}
