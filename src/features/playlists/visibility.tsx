import { Globe, Link2, Lock } from "lucide-react";

import type { PlaylistVisibility } from "@/lib/playlists/schema";

/** The small icon that goes with each visibility. Decorative: the label always says it in words. */
export function VisibilityIcon({ visibility, className }: { visibility: PlaylistVisibility; className?: string }) {
  const Icon = visibility === "private" ? Lock : visibility === "unlisted" ? Link2 : Globe;
  return <Icon className={className ?? "size-3.5"} aria-hidden="true" />;
}
