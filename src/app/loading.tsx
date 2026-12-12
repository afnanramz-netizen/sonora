import { LogoMark } from "@/components/brand/logo";

/** Shown while a page's dynamic content streams in. */
export default function Loading() {
  return (
    <main className="flex min-h-dvh items-center justify-center" aria-busy="true">
      <div className="flex flex-col items-center gap-4">
        <LogoMark className="size-12 animate-pulse" />
        <p className="text-xs tracking-[0.35em] text-ink-faint">SONORA</p>
      </div>
      <span className="sr-only" role="status">
        Loading
      </span>
    </main>
  );
}
