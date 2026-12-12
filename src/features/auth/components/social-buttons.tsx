/**
 * "Continue with Google / Apple" are placeholders. They are real disabled
 * buttons with the reason in text, because no sign-in provider is connected
 * yet. They carry no brand logos on purpose.
 */
export function SocialButtons() {
  return (
    <div>
      <div className="flex items-center gap-4 text-xs font-semibold tracking-wide text-ink-faint uppercase" aria-hidden="true">
        <span className="chrome-line h-px flex-1" />
        or
        <span className="chrome-line h-px flex-1" />
      </div>
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        {["Google", "Apple"].map((provider) => (
          <button
            key={provider}
            type="button"
            disabled
            className="glass flex h-12 cursor-not-allowed flex-col items-center justify-center rounded-full text-sm font-semibold text-ink-muted opacity-70"
          >
            <span>Continue with {provider}</span>
            <span className="-mt-0.5 text-[11px] font-medium text-ink-faint">Coming soon</span>
          </button>
        ))}
      </div>
    </div>
  );
}
