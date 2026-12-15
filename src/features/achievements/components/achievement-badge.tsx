import { Compass, DoorOpen, Headphones, Lock, Mic, Moon, Radio, Star, Users, type LucideIcon } from "lucide-react";

import { RARITY_COLOR, RARITY_LABEL } from "@/lib/achievements/present";
import type { AchievementCategory, Rarity } from "@/lib/achievements/types";
import { cn } from "@/lib/utils/cn";

const ICON_BY_CODE: Record<string, LucideIcon> = {
  first_listen: Headphones,
  social_butterfly: Users,
  room_explorer: Compass,
  night_owl: Moon,
  music_companion: Radio,
  room_creator: DoorOpen,
  voice_pioneer: Mic,
  community_star: Star,
};

const ICON_BY_CATEGORY: Record<AchievementCategory, LucideIcon> = {
  listening: Headphones,
  social: Users,
  rooms: DoorOpen,
  voice: Mic,
  community: Star,
};

export type BadgeSize = "sm" | "md" | "lg" | "xl";

const SIZE: Record<BadgeSize, { box: string; icon: string; lock: string }> = {
  sm: { box: "size-11", icon: "size-5", lock: "size-3.5 -right-0.5 -bottom-0.5 p-0.5" },
  md: { box: "size-16", icon: "size-7", lock: "size-5 right-0 bottom-0 p-1" },
  lg: { box: "size-24", icon: "size-10", lock: "size-6 right-0 bottom-0 p-1" },
  xl: { box: "size-36", icon: "size-16", lock: "size-8 right-1 bottom-1 p-1.5" },
};

/**
 * A medal for an achievement: a metal ring in the colour of its rarity around a
 * dark glass disc with its icon. A locked one is dimmed with a dashed ring and a
 * small lock. Decorative by default (the name is always written next to it);
 * pass `label` when a badge stands alone.
 */
export function AchievementBadge({
  code,
  category,
  rarity,
  locked = false,
  size = "md",
  label,
  className,
}: {
  code: string;
  category: AchievementCategory;
  rarity: Rarity;
  locked?: boolean;
  size?: BadgeSize;
  label?: string;
  className?: string;
}) {
  const Icon = ICON_BY_CODE[code] ?? ICON_BY_CATEGORY[category];
  const colors = RARITY_COLOR[rarity];
  const dimensions = SIZE[size];
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label ? `${label}, ${RARITY_LABEL[rarity].toLowerCase()}${locked ? ", locked" : ""}` : undefined}
      aria-hidden={label ? undefined : true}
      className={cn("relative inline-flex shrink-0 items-center justify-center rounded-full p-[3px]", dimensions.box, locked && "opacity-55 saturate-50", className)}
      style={{
        background: locked ? "transparent" : `conic-gradient(from 210deg, ${colors.ring}, rgb(255 255 255 / 0.75), ${colors.ring} 45%, rgb(0 0 0 / 0.25) 70%, ${colors.ring})`,
        border: locked ? `2px dashed ${colors.ring}` : undefined,
        boxShadow: locked ? undefined : `0 0 ${size === "xl" ? 48 : size === "lg" ? 28 : 14}px ${colors.glow}`,
      }}
    >
      <span
        className="flex size-full items-center justify-center rounded-full shadow-[inset_0_1px_0_var(--glass-highlight)]"
        style={{ color: colors.text, backgroundColor: "var(--surface)", backgroundImage: "radial-gradient(circle at 30% 25%, rgb(255 255 255 / 0.16), transparent 55%)" }}
      >
        <Icon className={dimensions.icon} strokeWidth={1.75} aria-hidden="true" />
      </span>
      {locked ? (
        <span className={cn("absolute rounded-full border border-border bg-surface text-ink-muted", dimensions.lock)}>
          <Lock className="size-full" aria-hidden="true" />
        </span>
      ) : null}
    </span>
  );
}
