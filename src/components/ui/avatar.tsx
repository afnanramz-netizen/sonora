"use client";

import { useState } from "react";

import { initials } from "@/lib/format";
import { cn } from "@/lib/utils/cn";
import type { PresenceStatus } from "@/types/content";

export type AvatarSize = "xs" | "sm" | "md" | "lg" | "xl" | "2xl";

const sizeClasses: Record<AvatarSize, string> = {
  xs: "size-6 text-[9px]",
  sm: "size-8 text-[11px]",
  md: "size-10 text-xs",
  lg: "size-14 text-base",
  xl: "size-20 text-xl",
  "2xl": "size-28 text-3xl",
};

const dotClasses: Record<AvatarSize, string> = {
  xs: "size-1.5",
  sm: "size-2",
  md: "size-2.5",
  lg: "size-3",
  xl: "size-3.5",
  "2xl": "size-4",
};

const statusColors: Record<PresenceStatus, string> = {
  online: "bg-success",
  away: "bg-warning",
  offline: "bg-ink-faint",
};

/**
 * An avatar: the person's own picture when they have uploaded one (`src`),
 * otherwise generated initials on a soft gradient of their hue, ringed in
 * chrome. If the picture cannot be loaded the initials show instead. SONORA
 * uses no photographs of real people in demo content.
 * Decorative by default; pass `label` when the avatar stands alone.
 */
export function Avatar({
  name,
  hue,
  src,
  size = "md",
  status,
  speaking = false,
  label,
  className,
}: {
  name: string;
  hue: number;
  /** Address of an uploaded picture. Leave out for the generated avatar. */
  src?: string | null;
  size?: AvatarSize;
  status?: PresenceStatus;
  /** Shows the "talking" ring (demo voice activity). */
  speaking?: boolean;
  label?: string;
  className?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(src) && failedSrc !== src;

  return (
    <span
      className={cn("relative inline-flex shrink-0", className)}
      role={label ? "img" : undefined}
      aria-label={label}
    >
      <span
        aria-hidden={label ? undefined : true}
        className={cn(
          "relative inline-flex items-center justify-center overflow-hidden rounded-full font-semibold tracking-wide text-white/95 ring-1 ring-white/25",
          "shadow-[0_0_0_2px_var(--canvas),0_4px_14px_-4px_rgb(0_0_0/0.5)]",
          speaking && "ring-2 ring-accent-hi shadow-[0_0_0_2px_var(--canvas),0_0_18px_2px_color-mix(in_srgb,var(--accent-hi)_60%,transparent)]",
          sizeClasses[size],
        )}
        style={{
          background: `radial-gradient(circle at 28% 22%, oklch(0.78 0.09 ${hue}) 0%, transparent 34%), linear-gradient(145deg, oklch(0.54 0.13 ${hue}), oklch(0.32 0.1 ${(hue + 28) % 360}))`,
          textShadow: "0 1px 2px rgb(0 0 0 / 0.35)",
        }}
      >
        {initials(name)}
        {showImage ? (
          // A plain <img>: the picture lives on the project's own storage address,
          // which next/image would need configured. It is already resized when uploaded.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src ?? undefined}
            alt=""
            width={256}
            height={256}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setFailedSrc(src ?? null)}
            className="absolute inset-0 size-full object-cover"
          />
        ) : null}
      </span>
      {status ? (
        <span
          className={cn(
            "absolute right-0 bottom-0 rounded-full ring-2 ring-canvas",
            dotClasses[size],
            statusColors[status],
          )}
        >
          <span className="sr-only">{status}</span>
        </span>
      ) : null}
    </span>
  );
}
