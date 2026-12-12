import Link from "next/link";
import { useId } from "react";

import { cn } from "@/lib/utils/cn";

/**
 * The SONORA mark: a polished chrome ring around a flowing "S" made of a sound
 * wave. Drawn as inline SVG so it is sharp at every size and follows the theme.
 */
export function LogoMark({ className }: { className?: string }) {
  // Several logos can be on one page (for example the sidebar, which is hidden on phones). SVG
  // gradients are looked up by id across the whole page, so every logo needs ids of its own.
  const uid = useId().replace(/:/g, "");
  const ring = `sn-logo-ring-${uid}`;
  const wave = `sn-logo-wave-${uid}`;
  const core = `sn-logo-core-${uid}`;
  return (
    <svg
      viewBox="0 0 40 40"
      className={cn("size-9", className)}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={ring} x1="4" y1="3" x2="36" y2="37" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.28" stopColor="#8fb3c7" />
          <stop offset="0.55" stopColor="#1e3a4b" />
          <stop offset="0.78" stopColor="#bfe4f3" />
          <stop offset="1" stopColor="#6f9db4" />
        </linearGradient>
        <linearGradient id={wave} x1="12" y1="8" x2="28" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#e9fbff" />
          <stop offset="0.5" stopColor="#7fd0ee" />
          <stop offset="1" stopColor="#3b8fb8" />
        </linearGradient>
        <radialGradient id={core} cx="0.35" cy="0.3" r="0.9">
          <stop offset="0" stopColor="#1f3d50" />
          <stop offset="1" stopColor="#07121a" />
        </radialGradient>
      </defs>
      <circle cx="20" cy="20" r="17" fill={`url(#${core})`} />
      <circle cx="20" cy="20" r="17" fill="none" stroke={`url(#${ring})`} strokeWidth="2.6" />
      <path
        d="M27.2 13.2c-1.6-2.6-5.2-3.5-8-2.4-3 1.2-3.9 4.6-1.4 6.6 2.2 1.8 5.6 2 7.6 4.2 2 2.2.6 5.6-2.4 6.4-2.8.8-5.9-.3-7.4-2.8"
        fill="none"
        stroke={`url(#${wave})`}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M10.5 18.5v3M13.2 16v8M26.8 16v8M29.5 18.5v3"
        stroke="#b9ecff"
        strokeOpacity="0.55"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Mark plus the SONORA wordmark. Links home unless `href` is null. */
export function Logo({
  href = "/",
  showWordmark = true,
  className,
  wordmarkClassName,
}: {
  href?: string | null;
  showWordmark?: boolean;
  className?: string;
  wordmarkClassName?: string;
}) {
  const content = (
    <>
      <LogoMark />
      {showWordmark ? (
        <span
          className={cn(
            "text-[15px] font-semibold tracking-[0.24em] text-ink",
            wordmarkClassName,
          )}
        >
          SONORA
        </span>
      ) : (
        <span className="sr-only">SONORA</span>
      )}
    </>
  );

  const classes = cn("inline-flex items-center gap-3", className);

  if (href === null) return <span className={classes}>{content}</span>;
  return (
    <Link href={href} className={classes} aria-label="SONORA home">
      {content}
    </Link>
  );
}
