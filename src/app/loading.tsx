/** Shown while a page's dynamic content streams in. */
export default function Loading() {
  return (
    <main
      className="flex min-h-dvh items-center justify-center"
      aria-busy="true"
    >
      <p className="animate-pulse text-sm tracking-[0.3em] text-ink-faint">
        SONORA
      </p>
      <span className="sr-only" role="status">
        Loading
      </span>
    </main>
  );
}
