import { Headphones, Lock } from "lucide-react";
import Link from "next/link";

import { CoverArt } from "@/components/music/cover-art";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { formatCount } from "@/lib/format";
import { getUser } from "@/lib/mock-data/lookup";
import { cn } from "@/lib/utils/cn";
import type { RoomSummary } from "@/types/content";

/**
 * A room as a card. The whole card is one link (the Join button stretches over
 * it), so there is a single, clear tab stop per room. Counts are demo values.
 */
export function RoomCard({
  room,
  className,
  compact = false,
}: {
  room: RoomSummary;
  className?: string;
  compact?: boolean;
}) {
  const host = getUser(room.hostId);

  return (
    <GlassCard as="article" interactive className={cn("group flex flex-col p-2.5", className)}>
      <div className={cn("relative overflow-hidden rounded-[0.95rem]", compact ? "aspect-[16/9]" : "aspect-[16/10]")}>
        <CoverArt
          spec={room.cover}
          className="transition-transform duration-700 group-hover:scale-105"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent" />
        <div className="absolute top-3 left-3 flex items-center gap-2">
          {room.live ? <Badge tone="live" onMedia>Live</Badge> : null}
          {room.isPrivate ? (
            <span className="inline-flex size-7 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur">
              <Lock className="size-3.5" aria-label="Private room" />
            </span>
          ) : null}
        </div>
        <span className="absolute top-3 right-3 rounded-full bg-black/45 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur">
          {room.category}
        </span>
        <div className="absolute inset-x-4 bottom-3 text-white">
          <h3 className="text-lg leading-tight font-bold text-balance">{room.name}</h3>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs font-medium text-white/80">
            <Headphones className="size-3.5" aria-hidden="true" />
            {formatCount(room.listeners)} listening
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3 px-1.5 pt-3 pb-1">
        {host ? <Avatar name={host.name} hue={host.hue} size="sm" /> : null}
        <p className="min-w-0 flex-1 truncate text-sm text-ink-muted">
          Hosted by <span className="font-semibold text-ink">{host?.name ?? "Someone"}</span>
        </p>
        <Link
          href={`/rooms/${room.id}`}
          className={cn(
            buttonClasses({ variant: "secondary", size: "sm" }),
            "after:absolute after:inset-0 after:content-[''] group-hover:border-accent/60",
          )}
        >
          Join<span className="sr-only"> {room.name}</span>
        </Link>
      </div>
    </GlassCard>
  );
}
