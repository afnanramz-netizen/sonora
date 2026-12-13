import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Logo } from "@/components/brand/logo";
import { ChromeRibbon } from "@/components/decor/chrome-ribbon";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { LiquidMetal } from "@/components/three/scene-frame";
import type { AccentVariant } from "@/components/three/accent-scene";

/**
 * Two-column frame of the sign-in pages: the form on the left and a liquid
 * chrome scene on the right (large screens only; on phones a soft ribbon sits
 * behind the form instead, so the page stays light).
 */
export function AuthShell({
  title,
  subtitle,
  scene,
  children,
  footer,
  eyebrow,
}: {
  title: string;
  subtitle: string;
  scene: AccentVariant;
  /** A small label above the title, e.g. a status badge. */
  eyebrow?: ReactNode;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="relative mx-auto grid min-h-dvh w-full max-w-[84rem] lg:grid-cols-[minmax(0,32rem)_minmax(0,1fr)] lg:gap-16 lg:px-8">
      <ChromeRibbon
        variant="loop"
        className="pointer-events-none absolute -top-20 -right-24 -z-10 size-[26rem] opacity-50 lg:hidden"
      />

      <div className="flex flex-col px-5 py-6 sm:px-8 lg:px-0">
        <header className="flex items-center justify-between">
          <Logo />
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex h-10 items-center gap-2 rounded-full px-3 text-sm font-semibold text-ink-muted transition-colors hover:text-ink"
            >
              <ArrowLeft className="size-4" aria-hidden="true" /> Home
            </Link>
            <ThemeToggle />
          </div>
        </header>

        <div className="flex flex-1 items-center py-10">
          <div className="glass-strong w-full rounded-panel p-6 sm:p-9">
            {eyebrow}
            <h1 className={`font-display ${eyebrow ? "mt-5" : ""} text-[clamp(2.25rem,5vw,3rem)] leading-[1.05] text-ink`}>
              {title}
            </h1>
            <p className="mt-3 text-base leading-7 text-ink-muted">{subtitle}</p>
            <div className="mt-8">{children}</div>
            <div className="mt-8 border-t border-border pt-6 text-center text-sm text-ink-muted">
              {footer}
            </div>
          </div>
        </div>
      </div>

      <div className="relative hidden lg:block">
        <div className="sticky top-0 h-dvh">
          <LiquidMetal variant={scene} className="feather absolute inset-0" />
        </div>
      </div>
    </div>
  );
}
