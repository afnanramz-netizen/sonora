"use client";

import { ExternalLink, Music2, UserRound } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { getJson, Problem } from "@/features/library/api-client";
import { parseTrackKey } from "@/lib/library/track-ref";
import type { ResolvedCatalogItem } from "@/lib/music/catalog/types";
import type { ResolvedTrack } from "@/lib/music/library/types";
import type { ArtistResult } from "@/lib/music/search/types";
import type { RecentPlay } from "@/lib/social/types";

export type Loaded<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; items: T[] };

/** Reads details for a list of ids from SONORA's own read routes, with the viewer's own connection. Cleans up if the page is left. */
export function useResolved<T>(url: string | null): Loaded<T> {
  const [result, setResult] = useState<{ url: string; value: Loaded<T> } | null>(null);

  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    getJson<{ results: T[] }>(url, controller.signal)
      .then((data) => setResult({ url, value: { state: "ready", items: data.results } }))
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setResult({ url, value: { state: "error", message: error instanceof Problem ? error.message : "The details could not be loaded." } });
      });
    return () => controller.abort();
  }, [url]);

  if (!url) return { state: "ready", items: [] };
  return result && result.url === url ? result.value : { state: "loading" };
}

const RECENT_SHOWN = 10;

export function ArtistsSection({ artistIds, isSelf }: { artistIds: string[]; isSelf: boolean }) {
  const loaded = useResolved<ResolvedCatalogItem>(artistIds.length > 0 ? `/api/v1/library/artists/resolve?items=${artistIds.join(",")}` : null);

  if (artistIds.length === 0) {
    return isSelf ? <p className="mt-3 text-sm text-ink-muted">Follow artists in your Library and they will show here.</p> : null;
  }
  if (loaded.state === "loading") {
    return (
      <ul className="mt-4 flex flex-wrap gap-3" aria-label="Loading artists">
        {artistIds.map((id) => (
          <li key={id} className="h-10 w-32 animate-pulse rounded-full bg-ink/10" />
        ))}
      </ul>
    );
  }
  if (loaded.state === "error") return <p className="mt-3 text-sm text-ink-muted">{loaded.message}</p>;

  const shown = loaded.items.filter((entry) => entry.status === "ok" && entry.item?.kind === "artist");
  const firstProblem = loaded.items.find((entry) => entry.status !== "ok");
  return (
    <>
      {shown.length > 0 ? (
        <ul className="mt-4 flex flex-wrap gap-2.5">
          {shown.map((entry) => {
            const artist = entry.item as ArtistResult;
            return (
              <li key={artist.providerId}>
                <Link href={`/artists/${artist.providerId}`} className="flex items-center gap-2.5 rounded-full border border-border bg-ink/5 py-1.5 pr-4 pl-1.5 text-sm font-semibold text-ink transition-colors hover:border-accent/50 hover:bg-ink/10">
                  <span className="relative flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-ink/10 text-ink-muted">
                    {artist.artworkUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={artist.artworkUrl} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
                    ) : (
                      <UserRound className="size-4" aria-hidden="true" />
                    )}
                  </span>
                  {artist.title}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
      {firstProblem?.message ? <p className="mt-3 text-sm text-ink-muted">{firstProblem.message}</p> : null}
    </>
  );
}

const OPEN_LABEL = { spotify: "Spotify", youtube: "YouTube" } as const;

export function RecentSection({ recent }: { recent: RecentPlay[] }) {
  const refs = recent.flatMap((play) => {
    const ref = parseTrackKey(`${play.provider}:${play.id}`);
    return ref ? [{ ref, playedAt: play.playedAt }] : [];
  });
  const loaded = useResolved<ResolvedTrack>(refs.length > 0 ? `/api/v1/library/resolve?items=${refs.slice(0, RECENT_SHOWN).map(({ ref }) => `${ref.provider}:${ref.providerId}`).join(",")}` : null);

  if (refs.length === 0) return <p className="mt-3 text-sm text-ink-muted">Nothing played yet.</p>;
  if (loaded.state === "loading") {
    return (
      <ul className="mt-4 space-y-2" aria-label="Loading songs">
        {refs.slice(0, RECENT_SHOWN).map(({ ref }) => (
          <li key={`${ref.provider}:${ref.providerId}`} className="h-12 animate-pulse rounded-xl bg-ink/10" />
        ))}
      </ul>
    );
  }
  if (loaded.state === "error") return <p className="mt-3 text-sm text-ink-muted">{loaded.message}</p>;

  return (
    <ul className="mt-3 -mx-2">
      {loaded.items.map((entry) => (
        <li key={`${entry.provider}:${entry.providerId}`} className="flex items-center gap-3 rounded-xl px-2 py-2">
          <span className="relative flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-ink/10 text-ink-muted">
            {entry.track?.artworkUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={entry.track.artworkUrl} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
            ) : (
              <Music2 className="size-5" aria-hidden="true" />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-ink">{entry.track?.title ?? "A song"}</span>
            <span className="block truncate text-xs text-ink-muted">{entry.track?.subtitle ?? entry.message ?? ""}</span>
          </span>
          <Badge tone="neutral">{OPEN_LABEL[entry.provider]}</Badge>
          {entry.track?.externalUrl ? (
            <a href={entry.track.externalUrl} target="_blank" rel="noopener noreferrer" className="rounded-full p-2 text-ink-muted hover:bg-ink/10 hover:text-ink">
              <ExternalLink className="size-4" aria-hidden="true" />
              <span className="sr-only">Open {entry.track.title} on {OPEN_LABEL[entry.provider]}</span>
            </a>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
