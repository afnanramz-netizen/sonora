"use client";

import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { CatalogMarkButton } from "@/features/library/components/catalog-mark-button";
import { formatReleaseDate } from "@/lib/library/catalog-list";
import type { AlbumResult } from "@/lib/music/search/types";

import { CatalogArt } from "./catalog-art";

const TYPE_LABEL = { album: "Album", single: "Single or EP", compilation: "Compilation" } as const;

/** One album of an artist: its cover (a link to the album page), name, date and a Save button. */
export function AlbumCard({ album }: { album: AlbumResult }) {
  const released = formatReleaseDate(album.releaseDate);
  return (
    <li className="glass flex flex-col gap-3 rounded-card p-3">
      <Link href={`/albums/${album.providerId}`} className="group flex flex-col gap-3 rounded-[8px]" aria-label={`Open the album ${album.title}`}>
        <CatalogArt url={album.artworkUrl} kind="album" large className="aspect-square w-full" />
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-semibold text-ink group-hover:underline">{album.title}</span>
          <span className="mt-0.5 block truncate text-sm text-ink-muted">{[released, album.totalTracks ? `${album.totalTracks} ${album.totalTracks === 1 ? "song" : "songs"}` : null].filter(Boolean).join(" · ")}</span>
        </span>
      </Link>
      <div className="flex items-center justify-between gap-2">
        {album.albumType ? (
          <Badge tone="neutral" className="px-2.5 py-0.5">
            {TYPE_LABEL[album.albumType]}
          </Badge>
        ) : (
          <span />
        )}
        <CatalogMarkButton kind="album" id={album.providerId} name={album.title} />
      </div>
    </li>
  );
}
