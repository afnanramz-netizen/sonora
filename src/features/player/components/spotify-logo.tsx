import { cn } from "@/lib/utils/cn";

/**
 * Spotify's own full logo (icon and wordmark), as Spotify's design guidelines
 * ask wherever Spotify content is shown: unaltered, never smaller than 70 px
 * wide, white on dark backgrounds and black on light ones, and never placed
 * over artwork. The files are Spotify's official package, unmodified.
 */
export function SpotifyLogo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Spotify's own SVG files, shown unaltered */}
      <img src="/brand/spotify/Full_Logo_White_RGB.svg" alt="Spotify" width={70} height={21} className="h-[21px] w-[70px] [[data-theme=light]_&]:hidden" />
      {/* eslint-disable-next-line @next/next/no-img-element -- Spotify's own SVG files, shown unaltered */}
      <img src="/brand/spotify/Full_Logo_Black_RGB.svg" alt="Spotify" width={70} height={21} className="hidden h-[21px] w-[70px] [[data-theme=light]_&]:block" />
    </span>
  );
}
