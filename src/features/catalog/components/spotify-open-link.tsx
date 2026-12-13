import { ExternalLink } from "lucide-react";

import { SpotifyLogo } from "@/features/player/components/spotify-logo";
import { spotifyCatalogUrl, type CatalogKind } from "@/lib/library/catalog-ref";
import { cn } from "@/lib/utils/cn";

/**
 * The link back to an album or artist on Spotify. Spotify asks for its logo
 * wherever its content is shown, and for a link back to that content; the words
 * are Spotify's "Open Spotify". It opens in a new tab and never covers any artwork.
 */
export function SpotifyOpenLink({ kind, id, name, className }: { kind: CatalogKind; id: string; name: string; className?: string }) {
  return (
    <a
      href={spotifyCatalogUrl(kind, id)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open ${name} on Spotify`}
      className={cn(
        "inline-flex h-10 items-center gap-2 rounded-full border border-border-strong px-4 text-[13px] font-semibold text-ink transition-colors hover:border-accent/60 hover:bg-ink/8",
        className,
      )}
    >
      <SpotifyLogo />
      <span>Open Spotify</span>
      <ExternalLink className="size-3.5" aria-hidden="true" />
    </a>
  );
}
