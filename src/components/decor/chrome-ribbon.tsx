import { cn } from "@/lib/utils/cn";

type RibbonVariant = "swirl" | "wave" | "loop";

const paths: Record<RibbonVariant, { body: string; edge: string; extra?: string }> = {
  swirl: {
    body: "M24 308 C 52 126, 224 36, 326 122 C 404 190, 332 332, 196 344 C 292 306, 332 224, 272 172 C 204 112, 104 158, 74 336 Z",
    edge: "M24 308 C 52 126, 224 36, 326 122 C 404 190, 332 332, 196 344",
    extra: "M120 380 C 40 330, 36 250, 90 190 C 70 260, 90 330, 168 372 Z",
  },
  wave: {
    body: "M-10 230 C 80 110, 170 340, 276 232 S 392 120, 420 168 L 420 214 C 388 182, 316 272, 280 296 C 178 392, 96 196, -10 290 Z",
    edge: "M-10 230 C 80 110, 170 340, 276 232 S 392 120, 420 168",
  },
  loop: {
    body: "M200 20 C 340 20, 400 150, 330 250 C 270 336, 130 330, 90 236 C 60 160, 110 90, 200 100 C 140 110, 120 170, 154 220 C 196 280, 290 270, 320 210 C 352 146, 300 70, 200 20 Z",
    edge: "M200 20 C 340 20, 400 150, 330 250 C 270 336, 130 330, 90 236",
  },
};

/**
 * A lightweight liquid-chrome ribbon drawn in SVG: layered gradients for the
 * metal, a bright edge highlight and a soft shadow. Used as decoration behind
 * panels where a full 3D scene would be too heavy. It follows the theme:
 * deep navy and icy cyan at night, silver and pearl by day.
 */
export function ChromeRibbon({
  variant = "swirl",
  className,
  flip = false,
}: {
  variant?: RibbonVariant;
  className?: string;
  flip?: boolean;
}) {
  const shape = paths[variant];
  const id = `rb-${variant}`;

  return (
    <svg
      viewBox="0 0 400 400"
      className={cn("pointer-events-none select-none", className)}
      style={flip ? { transform: "scaleX(-1)" } : undefined}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={`${id}-metal`} x1="0.05" y1="0.05" x2="0.95" y2="0.95">
          <stop offset="0" style={{ stopColor: "var(--rb-1)" }} />
          <stop offset="0.3" style={{ stopColor: "var(--rb-2)" }} />
          <stop offset="0.62" style={{ stopColor: "var(--rb-3)" }} />
          <stop offset="0.84" style={{ stopColor: "var(--rb-4)" }} />
          <stop offset="1" style={{ stopColor: "var(--rb-2)" }} />
        </linearGradient>
        <linearGradient id={`${id}-sheen`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#ffffff" stopOpacity="0.85" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <filter id={`${id}-soft`} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="9" />
        </filter>
      </defs>
      <path d={shape.body} fill="var(--rb-3)" opacity="0.35" filter={`url(#${id}-soft)`} transform="translate(8 14)" />
      <path d={shape.body} fill={`url(#${id}-metal)`} />
      {shape.extra ? <path d={shape.extra} fill={`url(#${id}-metal)`} opacity="0.85" /> : null}
      <path d={shape.edge} fill="none" stroke={`url(#${id}-sheen)`} strokeWidth="2.4" strokeLinecap="round" />
      <path d={shape.edge} fill="none" stroke="#ffffff" strokeOpacity="0.35" strokeWidth="0.8" transform="translate(3 4)" />
    </svg>
  );
}
