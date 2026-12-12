"use client";

import { ListMusic } from "lucide-react";

import { useToast } from "@/components/providers/toast-provider";
import { cn } from "@/lib/utils/cn";
import type { CoverSpec } from "@/types/content";

import { CoverArt } from "./cover-art";

/**
 * A playlist, album or collection as a card. Opening one is not built yet, so
 * pressing it says so instead of pretending.
 */
export function PlaylistCard({
  title,
  subtitle,
  cover,
  className,
}: {
  title: string;
  subtitle: string;
  cover: CoverSpec;
  className?: string;
}) {
  const toast = useToast();

  return (
    <article className={cn("group min-w-0", className)}>
      <button
        type="button"
        onClick={() =>
          toast({
            title: `${title}`,
            description: "Opening playlists arrives with the music phase. This is demo artwork.",
            tone: "info",
          })
        }
        aria-label={`${title}, ${subtitle}`}
        className="glass sheen relative block aspect-square w-full overflow-hidden rounded-card p-1.5 transition-[transform,border-color] duration-300 hover:-translate-y-1 hover:border-accent/60"
      >
        <span className="relative block size-full overflow-hidden rounded-[0.9rem]">
          <CoverArt spec={cover} className="transition-transform duration-700 group-hover:scale-105" />
          <span className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent" />
          <ListMusic className="absolute right-3 bottom-3 size-5 text-white/90" aria-hidden="true" />
        </span>
      </button>
      <h3 className="mt-3 truncate text-sm font-bold text-ink">{title}</h3>
      <p className="truncate text-xs text-ink-muted">{subtitle}</p>
    </article>
  );
}
