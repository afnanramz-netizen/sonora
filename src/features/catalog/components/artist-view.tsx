"use client";

import { Info, Loader2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageSkeleton } from "@/components/ui/skeleton";
import { CatalogMarkButton } from "@/features/library/components/catalog-mark-button";
import { spotifyCatalogUrl } from "@/lib/library/catalog-ref";
import type { AlbumResult, ArtistResult } from "@/lib/music/search/types";

import { groupAlbums } from "../read-state";
import { useArtistAlbums, useCatalogRead } from "../use-catalog-read";

import { AlbumCard } from "./album-card";
import { CatalogArt } from "./catalog-art";
import { CatalogNotice } from "./catalog-notice";
import { SpotifyOpenLink } from "./spotify-open-link";

/**
 * An artist page: name, picture, the artist's albums, singles and EPs, Follow, and
 * the link back to Spotify. It shows ONLY what Spotify provides to apps. Spotify's
 * Web API has no biography, no popular songs, no genres and no follower count for
 * third-party apps, so none are shown and none are invented; the page says so.
 */
export function ArtistView({ artistId }: { artistId: string }) {
  const { state, retry } = useCatalogRead<ArtistResult>(`/api/v1/music/artists/${artistId}`);

  if (state.phase === "loading") return <PageSkeleton label="Opening the artist" />;
  if (state.phase === "failed" || state.status !== "ok" || !state.data) {
    return (
      <CatalogNotice
        kind="artist"
        status={state.phase === "failed" || state.status === "ok" ? null : state.status}
        message={state.message ?? "SONORA could not open this artist. Try again."}
        connectHref={`/auth/spotify/start?next=/artists/${artistId}`}
        onRetry={retry}
      />
    );
  }
  return <ArtistContent artist={state.data} />;
}

function ArtistContent({ artist }: { artist: ArtistResult }) {
  const { state, loadMore, retry } = useArtistAlbums(artist.providerId);
  const { albums, singles } = groupAlbums(state.items);

  return (
    <div>
      <div className="flex flex-col gap-6 sm:flex-row sm:items-end">
        <CatalogArt url={artist.artworkUrl} kind="artist" large className="size-48 sm:size-56" />
        <div className="min-w-0 flex-1">
          <Badge tone="accent">Artist</Badge>
          <h1 className="mt-3 font-display text-[clamp(2rem,4vw,3.25rem)] leading-[1.05] text-ink">{artist.title}</h1>
          {artist.genres.length > 0 ? <p className="mt-3 text-base text-ink-muted">{artist.genres.slice(0, 3).join(", ")}</p> : null}
          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <CatalogMarkButton kind="artist" id={artist.providerId} name={artist.title} variant="labelled" />
            <SpotifyOpenLink kind="artist" id={artist.providerId} name={artist.title} />
          </div>
        </div>
      </div>

      <p className="mt-6 flex max-w-2xl items-start gap-2.5 text-sm leading-6 text-ink-muted">
        <Info className="mt-0.5 size-4 shrink-0 text-accent-text" aria-hidden="true" />
        <span>
          Spotify does not share artist biographies, popular songs or follower counts with apps like SONORA, so none are shown here. Everything below is what Spotify lists for this artist.
        </span>
      </p>

      <div className="mt-10 flex flex-col gap-10">
        {state.phase === "loading" ? <PageSkeleton label="Loading albums" /> : null}

        {state.phase === "failed" || (state.phase === "ready" && state.status !== "ok") ? (
          <CatalogNotice
            kind="artist"
            status={state.phase === "failed" || state.status === "ok" ? null : state.status}
            message={state.message ?? "SONORA could not load this artist's albums."}
            connectHref={`/auth/spotify/start?next=/artists/${artist.providerId}`}
            onRetry={retry}
          />
        ) : null}

        {state.phase === "ready" && state.status === "ok" && state.items.length === 0 ? (
          <p className="text-sm leading-6 text-ink-muted">Spotify lists no albums, singles or EPs for this artist.</p>
        ) : null}

        {albums.length > 0 ? <AlbumGrid id="artist-albums" title="Albums" items={albums} /> : null}
        {singles.length > 0 ? <AlbumGrid id="artist-singles" title="Singles and EPs" items={singles} /> : null}

        {state.phase === "ready" && state.status === "ok" && state.message ? <p className="text-sm text-ink-muted">{state.message}</p> : null}

        {state.nextCursor ? (
          <div>
            <Button variant="secondary" size="sm" onClick={loadMore} disabled={state.loadingMore} aria-busy={state.loadingMore}>
              {state.loadingMore ? <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : null} Show more
            </Button>
          </div>
        ) : state.phase === "ready" && state.status === "ok" && state.items.length > 0 ? (
          <p className="text-sm text-ink-muted">
            That is every album, single and EP Spotify gave SONORA for this artist.{" "}
            <a href={spotifyCatalogUrl("artist", artist.providerId)} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink underline">
              See everything on Spotify
            </a>
            .
          </p>
        ) : null}
      </div>
    </div>
  );
}

function AlbumGrid({ id, title, items }: { id: string; title: string; items: readonly AlbumResult[] }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="font-display text-2xl text-ink">
        {title}
      </h2>
      <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {items.map((album) => (
          <AlbumCard key={album.providerId} album={album} />
        ))}
      </ul>
    </section>
  );
}
