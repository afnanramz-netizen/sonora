import { Compass } from "lucide-react";
import Link from "next/link";

import { Logo } from "@/components/brand/logo";
import { ChromeRibbon } from "@/components/decor/chrome-ribbon";
import { buttonClasses } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main id="main" className="clip-x relative flex min-h-dvh flex-col items-center justify-center px-6 py-16 text-center">
      <ChromeRibbon variant="loop" className="pointer-events-none absolute -z-10 size-[34rem] max-w-full opacity-40" />
      <Logo />
      <span
        className="glass mt-12 flex size-16 items-center justify-center rounded-full text-accent-text"
        aria-hidden="true"
      >
        <Compass className="size-7" />
      </span>
      <p className="mt-6 font-mono text-sm text-ink-faint">404</p>
      <h1 className="font-display mt-2 text-5xl leading-tight text-ink sm:text-6xl">Page not found</h1>
      <p className="mt-4 max-w-md text-base leading-7 text-ink-muted">
        That page does not exist, or it has moved. Let&apos;s get you back to the music.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link href="/" className={buttonClasses({ size: "lg" })}>
          Back to the start
        </Link>
        <Link href="/rooms" className={buttonClasses({ variant: "secondary", size: "lg" })}>
          Browse rooms
        </Link>
      </div>
    </main>
  );
}
