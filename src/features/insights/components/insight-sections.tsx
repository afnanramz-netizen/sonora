"use client";

import { Loader2, Music2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { getJson, Problem } from "@/features/library/api-client";
import { useResolved } from "@/features/social/components/taste-sections";
import { formatDuration } from "@/lib/insights/ranges";
import type { Companion, GenreReport, TopTrack } from "@/lib/insights/types";
import type { ResolvedTrack } from "@/lib/music/library/types";
import { hueFromId } from "@/lib/profiles/profile";

const OPEN_LABEL = { spotify: "Spotify", youtube: "YouTube" } as const;

/** Your most-listened songs, named through your own Spotify or YouTube connection (SONORA stores only ids). */
export function TopSongs({ tracks }: { tracks: readonly TopTrack[] }) {
  const loaded = useResolved<ResolvedTrack>(tracks.length > 0 ? `/api/v1/library/resolve?items=${tracks.map((track) => `${track.provider}:${track.id}`).join(",")}` : null);

  if (tracks.length === 0) return <p className="mt-3 text-sm text-ink-muted">No songs in this range yet.</p>;
  const byKey = new Map<string, ResolvedTrack>();
  if (loaded.state === "ready") for (const entry of loaded.items) byKey.set(`${entry.provider}:${entry.providerId}`, entry);

  return (
    <>
      {loaded.state === "error" ? <p className="mt-3 text-sm text-ink-muted">{loaded.message}</p> : null}
      <ol className="mt-3 -mx-2">
        {tracks.map((track, index) => {
          const detail = byKey.get(`${track.provider}:${track.id}`);
          return (
            <li key={`${track.provider}:${track.id}`} className="flex items-center gap-3 rounded-xl px-2 py-2">
              <span className="w-5 shrink-0 text-center text-sm font-semibold text-ink-faint tabular-nums">{index + 1}</span>
              <span className="relative flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-ink/10 text-ink-muted">
                {detail?.track?.artworkUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={detail.track.artworkUrl} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
                ) : loaded.state === "loading" ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Music2 className="size-5" aria-hidden="true" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-ink">{detail?.track?.title ?? (loaded.state === "loading" ? "Loading…" : "A song")}</span>
                <span className="block truncate text-xs text-ink-muted">{detail?.track?.subtitle ?? detail?.message ?? OPEN_LABEL[track.provider]}</span>
              </span>
              <Badge tone="neutral">{formatDuration(track.seconds)}</Badge>
            </li>
          );
        })}
      </ol>
    </>
  );
}

type GenreState = { key: string; report: GenreReport } | { key: string; error: string };

/** The genres of your Spotify songs, read now with your own Spotify connection. */
export function GenreSection({ from, to, hasSpotifyTime }: { from: string; to: string; hasSpotifyTime: boolean }) {
  const key = `${from}|${to}`;
  const [state, setState] = useState<GenreState | null>(null);

  useEffect(() => {
    if (!hasSpotifyTime) return;
    const controller = new AbortController();
    getJson<GenreReport>(`/api/v1/insights/genres?from=${from}&to=${to}`, controller.signal)
      .then((report) => setState({ key, report }))
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setState({ key, error: error instanceof Problem ? error.message : "The genres could not be loaded." });
      });
    return () => controller.abort();
  }, [from, to, key, hasSpotifyTime]);

  if (!hasSpotifyTime) {
    return <p className="mt-3 text-sm leading-6 text-ink-muted">Genres are read from your Spotify songs. They appear after you listen in a Spotify room. YouTube videos carry no genre, so they are never guessed.</p>;
  }
  const current = state && state.key === key ? state : null;
  if (!current) {
    return (
      <p className="mt-3 flex items-center gap-2 text-sm text-ink-muted" role="status">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Reading genres…
      </p>
    );
  }
  if ("error" in current) return <p className="mt-3 text-sm text-ink-muted">{current.error}</p>;

  const { report } = current;
  if (report.status !== "ok") return <p className="mt-3 text-sm text-ink-muted">{report.message ?? "No Spotify songs in this range yet."}</p>;
  if (report.genres.length === 0) return <p className="mt-3 text-sm text-ink-muted">Spotify lists no genres for these songs&apos; artists, so there is nothing to show.</p>;

  const top = report.genres[0]!.seconds;
  return (
    <>
      <ul className="mt-4 space-y-3">
        {report.genres.map((entry) => (
          <li key={entry.genre}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="truncate font-semibold text-ink capitalize">{entry.genre}</span>
              <span className="shrink-0 text-xs text-ink-muted tabular-nums">{formatDuration(entry.seconds)}</span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-ink/10" aria-hidden="true">
              <div className="h-full rounded-full bg-[image:var(--btn-bg)]" style={{ width: `${Math.max(4, Math.round((entry.seconds / top) * 100))}%` }} />
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs leading-5 text-ink-faint">
        From your {report.songs} most-listened Spotify {report.songs === 1 ? "song" : "songs"}; {report.coveredSongs} of them {report.coveredSongs === 1 ? "has" : "have"} a genre. A song counts for every genre of its artists, so the bars show reach and do not add up to 100%.
      </p>
    </>
  );
}

/** The people you listened with the most (at least a minute together), your own record only. */
export function CompanionList({ companions }: { companions: readonly Companion[] }) {
  if (companions.length === 0) {
    return <p className="mt-3 text-sm leading-6 text-ink-muted">Nobody yet. When you and someone else are both listening in the same room, the time you shared is counted here.</p>;
  }
  return (
    <ul className="mt-3 -mx-2">
      {companions.map((person) => (
        <li key={person.id}>
          <Link href={`/u/${person.username}`} className="flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-ink/10">
            <Avatar name={person.displayName} hue={hueFromId(person.id)} src={person.avatarUrl} size="md" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-ink">{person.displayName}</span>
              <span className="block truncate text-xs text-ink-faint">@{person.username}</span>
            </span>
            <Badge tone="accent">{formatDuration(person.seconds)}</Badge>
          </Link>
        </li>
      ))}
    </ul>
  );
}
