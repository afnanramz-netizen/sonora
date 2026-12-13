"use client";

import { ExternalLink } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { CatalogMarkButton } from "@/features/library/components/catalog-mark-button";
import { formatReleaseDate } from "@/lib/library/catalog-list";
import { spotifyCatalogUrl, type CatalogKind } from "@/lib/library/catalog-ref";
import type { ResolvedCatalogItem } from "@/lib/music/catalog/types";

import { CatalogArt } from "./catalog-art";

/**
 * One saved album or followed artist in the Library. When its details were read it
 * shows the name, cover and (for an album) artists and year, exactly as Spotify
 * gave them. When they could not be read it still appears, says why in a sentence,
 * and can still be opened or removed, because the id is all SONORA has.
 */
export function CatalogRow({
  kind,
  providerId,
  resolved,
  loading,
  note,
}: {
  kind: CatalogKind;
  providerId: string;
  resolved: ResolvedCatalogItem | undefined;
  loading: boolean;
  /** "Saved 3 days ago" / "Followed today" */
  note: string;
}) {
  const item = resolved?.status === "ok" ? resolved.item : null;
  const noun = kind === "album" ? "album" : "artist";
  const title = item ? item.title : loading || !resolved ? `Loading ${noun}...` : `Spotify ${noun}`;
  const detail =
    item && item.kind === "album"
      ? [item.artists.join(", "), formatReleaseDate(item.releaseDate)?.slice(-4)].filter(Boolean).join(" · ") || null
      : null;
  const reason = item || loading || !resolved ? null : resolved.message;
  const page = `/${kind === "album" ? "albums" : "artists"}/${providerId}`;

  return (
    <li className="glass flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card p-2.5 pr-3 sm:gap-x-4 sm:p-3" aria-busy={loading || !resolved}>
      <CatalogArt url={item?.artworkUrl ?? null} kind={kind} className="size-14 sm:size-16" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold text-ink">
          {resolved?.status === "not_found" ? (
            title
          ) : (
            <Link href={page} className="hover:underline">
              {title}
            </Link>
          )}
        </p>
        {detail ? <p className="mt-0.5 truncate text-sm text-ink-muted">{detail}</p> : null}
        {reason ? <p className="mt-0.5 text-sm text-ink-muted">{reason}</p> : null}
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <Badge tone="accent" className="px-2.5 py-0.5">
            Spotify
          </Badge>
          {note ? <span className="text-xs text-ink-faint">{note}</span> : null}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1 max-sm:basis-full max-sm:justify-end sm:gap-1.5">
        <CatalogMarkButton kind={kind} id={providerId} name={item?.title ?? `this ${noun}`} />
        {resolved?.status === "not_found" ? null : (
          <Link
            href={page}
            className="inline-flex h-10 shrink-0 items-center rounded-full border border-border-strong px-3 text-[13px] font-semibold text-ink transition-colors hover:border-accent/60 hover:bg-ink/8 sm:px-4"
            aria-label={`View the ${noun}${item ? ` ${item.title}` : ""}`}
          >
            View
          </Link>
        )}
        <a
          href={spotifyCatalogUrl(kind, providerId)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open in Spotify: ${item?.title ?? `Spotify ${noun}`}`}
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-border-strong px-3 text-[13px] font-semibold text-ink transition-colors hover:border-accent/60 hover:bg-ink/8 sm:px-4"
        >
          <span>Open in Spotify</span>
          <ExternalLink className="size-4 max-sm:hidden" aria-hidden="true" />
        </a>
      </div>
    </li>
  );
}

export function CatalogRowSkeleton() {
  return (
    <li aria-hidden="true" className="glass flex items-center gap-4 rounded-card p-3">
      <div className="size-14 shrink-0 animate-pulse rounded-[4px] bg-ink/10 sm:size-16" />
      <div className="flex-1 space-y-2">
        <div className="h-4 w-2/3 animate-pulse rounded bg-ink/10" />
        <div className="h-3 w-1/3 animate-pulse rounded bg-ink/10" />
      </div>
    </li>
  );
}
