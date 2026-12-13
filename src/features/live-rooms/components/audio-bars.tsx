import type { CSSProperties } from "react";

import { cn } from "@/lib/utils/cn";

const BAR_COUNT = 28;

/** Each bar gets its own speed and starting point, from its place in the row (the same every time). */
const BARS = Array.from({ length: BAR_COUNT }, (_, index) => ({
  index,
  style: {
    animationDuration: `${620 + ((index * 53) % 7) * 110}ms`,
    animationDelay: `-${(index * 137) % 900}ms`,
  } satisfies CSSProperties,
}));

/**
 * Decorative level bars. They move while `active` and rest otherwise. They are
 * NOT a reading of the sound: YouTube's player gives a page no access to its audio,
 * so this only shows that the room is playing. Hidden from screen readers.
 */
export function AudioBars({ active, className }: { active: boolean; className?: string }) {
  return (
    <div className={cn("sn-bars", className)} data-active={active ? "true" : "false"} aria-hidden="true">
      {BARS.map((bar) => (
        <i key={bar.index} style={bar.style} />
      ))}
    </div>
  );
}
