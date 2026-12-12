import { cn } from "@/lib/utils/cn";

/**
 * The still image of the hero: the same chrome headphones on their mirrored
 * platform, drawn as SVG. It shows while the 3D scene downloads, and stays for
 * anyone whose device cannot run WebGL, who asked to save data, or whose 3D
 * scene fails. The page must look finished with only this.
 */
export function HeadphonesPoster({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 720 660"
      className={cn("size-full", className)}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient id="hp-pool" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" style={{ stopColor: "var(--accent-hi)", stopOpacity: 0.5 }} />
          <stop offset="0.6" style={{ stopColor: "var(--accent)", stopOpacity: 0.16 }} />
          <stop offset="1" style={{ stopColor: "var(--accent)", stopOpacity: 0 }} />
        </radialGradient>
        <linearGradient id="hp-wall" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1d3a50" />
          <stop offset="1" stopColor="#050a0f" />
        </linearGradient>
        <radialGradient id="hp-top" cx="0.5" cy="0.35" r="0.7">
          <stop offset="0" stopColor="#14293a" />
          <stop offset="1" stopColor="#050c12" />
        </radialGradient>
        <linearGradient id="hp-rim" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#4a6a7e" />
          <stop offset="0.25" stopColor="#f4fbff" />
          <stop offset="0.5" stopColor="#7d9cb0" />
          <stop offset="0.75" stopColor="#ffffff" />
          <stop offset="1" stopColor="#4a6a7e" />
        </linearGradient>
        <linearGradient id="hp-band" x1="0" y1="0" x2="1" y2="0.2">
          <stop offset="0" stopColor="#5b7a8d" />
          <stop offset="0.22" stopColor="#f6fcff" />
          <stop offset="0.5" stopColor="#8aaabd" />
          <stop offset="0.74" stopColor="#ffffff" />
          <stop offset="1" stopColor="#4d6c7f" />
        </linearGradient>
        <linearGradient id="hp-cup" x1="0.1" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.3" stopColor="#a9c3d2" />
          <stop offset="0.62" stopColor="#2c4658" />
          <stop offset="0.86" stopColor="#cfe5f0" />
          <stop offset="1" stopColor="#6c8ea2" />
        </linearGradient>
        <linearGradient id="hp-cup-back" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8fb0c3" />
          <stop offset="1" stopColor="#1b3140" />
        </linearGradient>
        <radialGradient id="hp-glass" cx="0.35" cy="0.3" r="0.9">
          <stop offset="0" stopColor="#1f3a4d" />
          <stop offset="0.5" stopColor="#07121b" />
          <stop offset="1" stopColor="#020609" />
        </radialGradient>
        <linearGradient id="hp-ribbon" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="0.35" stopColor="#6fb6dd" stopOpacity="0.9" />
          <stop offset="0.7" stopColor="#12304a" stopOpacity="0.9" />
          <stop offset="1" stopColor="#bfe7f6" stopOpacity="0.9" />
        </linearGradient>
      </defs>

      {/* Liquid-metal ribbons behind and around */}
      <path
        d="M30 470 C 60 240, 210 120, 380 150 C 520 175, 660 90, 700 250 C 640 160, 540 230, 400 215 C 250 200, 150 290, 130 520 Z"
        fill="url(#hp-ribbon)"
        opacity="0.55"
      />
      <path
        d="M70 600 C 20 420, 90 250, 250 190 C 150 280, 130 420, 190 560 Z"
        fill="url(#hp-ribbon)"
        opacity="0.45"
      />

      {/* Pool of light under the stage */}
      <ellipse cx="360" cy="545" rx="345" ry="105" fill="url(#hp-pool)" />

      {/* Platform */}
      <path d="M92 520 v36 a268 66 0 0 0 536 0 v-36 Z" fill="url(#hp-wall)" />
      <ellipse cx="360" cy="520" rx="268" ry="66" fill="url(#hp-top)" stroke="url(#hp-rim)" strokeWidth="5" />
      <ellipse
        cx="360"
        cy="520"
        rx="240"
        ry="56"
        fill="none"
        strokeWidth="2.5"
        style={{ stroke: "var(--accent-hi)", opacity: 0.85 }}
      />
      <ellipse cx="360" cy="556" rx="268" ry="66" fill="none" strokeWidth="2" style={{ stroke: "var(--accent-hi)", opacity: 0.45 }} />

      {/* Headphones */}
      <g transform="rotate(-3 360 330)">
        {/* Headband */}
        <path
          d="M176 392 C 160 196, 250 80, 364 80 C 478 80, 570 196, 552 392"
          fill="none"
          stroke="url(#hp-band)"
          strokeWidth="30"
          strokeLinecap="round"
        />
        <path
          d="M176 392 C 160 196, 250 80, 364 80 C 478 80, 570 196, 552 392"
          fill="none"
          stroke="#ffffff"
          strokeOpacity="0.55"
          strokeWidth="3"
          strokeLinecap="round"
          transform="translate(-3 -9)"
        />
        <path
          d="M204 340 C 196 222, 268 134, 364 134 C 460 134, 532 222, 524 340"
          fill="none"
          stroke="#0a1620"
          strokeWidth="16"
          strokeLinecap="round"
          opacity="0.92"
        />

        {/* Far cup */}
        <rect x="118" y="344" width="96" height="196" rx="46" fill="url(#hp-cup-back)" />
        <rect x="188" y="362" width="46" height="160" rx="22" fill="#0c1822" />

        {/* Near cup, turned to face us */}
        <ellipse cx="520" cy="452" rx="84" ry="114" fill="url(#hp-cup-back)" />
        <ellipse cx="540" cy="448" rx="92" ry="118" fill="url(#hp-cup)" />
        <ellipse cx="540" cy="448" rx="68" ry="90" fill="none" stroke="#ffffff" strokeOpacity="0.7" strokeWidth="3" />
        <ellipse cx="540" cy="448" rx="62" ry="84" fill="url(#hp-glass)" />
        <ellipse cx="540" cy="448" rx="38" ry="52" fill="none" strokeWidth="3.5" style={{ stroke: "var(--accent-hi)", opacity: 0.9 }} />
        <ellipse cx="540" cy="448" rx="13" ry="17" fill="url(#hp-rim)" />
        <path d="M486 372 C 520 346, 566 346, 598 372" fill="none" stroke="#ffffff" strokeOpacity="0.45" strokeWidth="5" strokeLinecap="round" />
      </g>
    </svg>
  );
}
