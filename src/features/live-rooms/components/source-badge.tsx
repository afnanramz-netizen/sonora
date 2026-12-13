import { Music2, PlayCircle, Radio } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { getSourceCapabilities, type MusicSourceId } from "@/lib/music/sources/capabilities";

const ICONS = { sonora: Radio, spotify: Music2, youtube: PlayCircle } as const;

/**
 * Says where a room's music comes from, and how it behaves, in words. The
 * source is never hidden: it is on every room card and at the top of the room.
 */
export function SourceBadge({ source, showMode = false }: { source: MusicSourceId; showMode?: boolean }) {
  const capabilities = getSourceCapabilities(source);
  const Icon = ICONS[source];
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Badge tone="accent">
        <Icon className="size-3.5" aria-hidden="true" />
        {capabilities.label}
      </Badge>
      {showMode ? <Badge tone="neutral">{capabilities.modeLabel}</Badge> : null}
      {capabilities.availability === "coming_soon" ? <Badge tone="pending">Coming soon</Badge> : null}
    </span>
  );
}
