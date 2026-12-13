import { ListMusic } from "lucide-react";

import { cn } from "@/lib/utils/cn";

/** A number from the playlist's id, so the same playlist always gets the same colours. */
function hueOf(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) % 360;
  return hash;
}

/**
 * A playlist's cover. It is made by SONORA from the playlist's id (two colours and
 * an icon), never from Spotify or YouTube artwork: their rules do not allow
 * artwork to be altered or combined into a collage, so none is.
 */
export function PlaylistCover({ id, className }: { id: string; className?: string }) {
  const hue = hueOf(id);
  return (
    <span
      aria-hidden="true"
      className={cn("flex shrink-0 items-center justify-center overflow-hidden rounded-control text-white/90", className)}
      style={{ backgroundImage: `linear-gradient(135deg, hsl(${hue} 55% 42%), hsl(${(hue + 50) % 360} 60% 26%))` }}
    >
      <ListMusic className="size-1/3" />
    </span>
  );
}
