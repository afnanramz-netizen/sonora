"use client";

import { useId } from "react";

import { stickerById, type StickerIcon } from "@/lib/messaging/stickers";
import { cn } from "@/lib/utils/cn";

/** The little pictures on the stickers, drawn on a 24 by 24 grid in white. */
function Icon({ name }: { name: StickerIcon }) {
  const line = { fill: "none", stroke: "#fff", strokeWidth: 2.4, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  switch (name) {
    case "heart":
      return <path fill="#fff" d="M12 21C5 16 2 12.5 2 8.8 2 6.2 4 4.5 6.3 4.5c1.9 0 3.5 1 4.7 2.9 1.2-1.9 2.8-2.9 4.7-2.9C18 4.5 20 6.2 20 8.8c0 3.7-3 7.2-8 12.2z" />;
    case "star":
      return <path fill="#fff" d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z" />;
    case "bolt":
      return <path fill="#fff" d="M13.5 2L4 14h6l-1.5 8L20 9.5h-6.5z" />;
    case "note":
      return <path fill="#fff" d="M19 3v11.5a3 3 0 11-2-2.8V6.3L10 7.7v9.8a3 3 0 11-2-2.8V5l11-2z" />;
    case "flame":
      return <path fill="#fff" d="M12.5 2c.6 3.8 5.5 6 5.5 11a6 6 0 01-12 0c0-2.2 1-3.8 2.2-4.8.1 1.8.9 2.9 2 3.2-.4-3.8-.3-6 2.3-9.4z" />;
    case "moon":
      return <path fill="#fff" d="M20.5 14.5A8.5 8.5 0 119.5 3.5a7 7 0 0011 11z" />;
    case "check":
      return <path {...line} strokeWidth={3.4} d="M4.5 12.5l5 5L19.5 6.5" />;
    case "smile":
      return (
        <g>
          <circle {...line} cx="12" cy="12" r="9" />
          <path {...line} d="M8 14c1 2 2.4 3 4 3s3-1 4-3" />
          <circle cx="9" cy="9.5" r="1.3" fill="#fff" />
          <circle cx="15" cy="9.5" r="1.3" fill="#fff" />
        </g>
      );
    case "wave":
      return <path {...line} strokeWidth={3} d="M2.5 9c2-3 4-3 6 0s4 3 6 0 4-3 6 0M2.5 16c2-3 4-3 6 0s4 3 6 0 4-3 6 0" />;
    case "phones":
      return (
        <g>
          <path {...line} d="M4.5 15v-3a7.5 7.5 0 0115 0v3" />
          <rect x="3" y="14" width="4" height="7" rx="1.5" fill="#fff" />
          <rect x="17" y="14" width="4" height="7" rx="1.5" fill="#fff" />
        </g>
      );
    case "clock":
      return (
        <g>
          <circle {...line} cx="12" cy="12" r="9" />
          <path {...line} d="M12 7v5.2l3.2 2" />
        </g>
      );
    case "replay":
      return <path {...line} d="M20 12a8 8 0 11-2.6-5.9M20 3.5v5h-5" />;
  }
}

/**
 * A built-in sticker, drawn from its description: a tilted rounded card with a colour gradient, a white
 * edge like a cut-out sticker, a small picture and big letters. It is a picture with a name for screen
 * readers, and it needs nothing downloaded.
 */
export function StickerArt({ id, size = 128, className }: { id: string; size?: number; className?: string }) {
  const gradientId = useId();
  const shadowId = useId();
  const sticker = stickerById(id);
  if (!sticker) {
    return (
      <span role="img" aria-label="Sticker" className={cn("inline-flex items-center justify-center rounded-2xl border border-dashed border-border text-xs text-ink-muted", className)} style={{ width: size, height: size }}>
        Sticker
      </span>
    );
  }
  const two = sticker.lines.length === 2;
  const longest = Math.max(...sticker.lines.map((line) => line.length));
  // Big letters, but never wider than the card: heavy capitals take about 0.8 of the size each.
  const fontSize = Math.min(two ? 28 : 40, 110 / (0.8 * longest));
  return (
    <svg role="img" aria-label={`Sticker: ${sticker.label}`} viewBox="0 0 160 160" width={size} height={size} className={cn("shrink-0 select-none", className)}>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={sticker.from} />
          <stop offset="1" stopColor={sticker.to} />
        </linearGradient>
        <filter id={shadowId} x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="4" stdDeviation="4" floodColor="#000" floodOpacity="0.35" />
        </filter>
      </defs>
      <g transform={`rotate(${sticker.tilt} 80 80)`} filter={`url(#${shadowId})`}>
        <rect x="14" y="14" width="132" height="132" rx="38" fill={`url(#${gradientId})`} stroke="#fff" strokeWidth="7" />
        <g transform={two ? "translate(58 24) scale(1.8)" : "translate(48 22) scale(2.6)"}>
          <Icon name={sticker.icon} />
        </g>
        {sticker.lines.map((line, index) => (
          <text
            key={line}
            x="80"
            y={two ? 100 + index * 31 : 128}
            textAnchor="middle"
            fontSize={fontSize}
            fontWeight={900}
            fontFamily='"Arial Black", "Helvetica Neue", Arial, system-ui, sans-serif'
            fill="#fff"
            stroke="rgba(0,0,0,0.3)"
            strokeWidth="4"
            paintOrder="stroke"
            strokeLinejoin="round"
            letterSpacing="0.5"
          >
            {line}
          </text>
        ))}
      </g>
    </svg>
  );
}
