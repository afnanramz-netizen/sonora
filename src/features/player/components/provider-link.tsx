import { ExternalLink } from "lucide-react";

import type { LibraryProvider } from "@/lib/library/track-ref";
import { playerCapabilities, providerUrl } from "@/lib/music/player/capabilities";
import { cn } from "@/lib/utils/cn";

import { SpotifyLogo } from "./spotify-logo";

/**
 * The link back to the song on its own service. Spotify asks for its logo and
 * the words "Play on Spotify" wherever its songs are shown; YouTube's link says
 * "Watch on YouTube". It opens in a new tab and never covers any artwork.
 */
export function ProviderLink({
  provider,
  providerId,
  title,
  className,
  compact = false,
}: {
  provider: LibraryProvider;
  providerId: string;
  title: string;
  className?: string;
  /** Logo only (the words stay available to screen readers). */
  compact?: boolean;
}) {
  const label = playerCapabilities(provider).openLabel;
  return (
    <a
      href={providerUrl(provider, providerId)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${label}: ${title}`}
      className={cn("inline-flex items-center gap-2 rounded-full text-[13px] font-semibold text-ink-muted transition-colors hover:text-ink", className)}
    >
      {provider === "spotify" ? <SpotifyLogo /> : null}
      <span className={cn(compact && "sr-only")}>{label}</span>
      {provider === "youtube" || !compact ? <ExternalLink className="size-3.5" aria-hidden="true" /> : null}
    </a>
  );
}
