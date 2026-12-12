"use client";

import { Check } from "lucide-react";
import { useId } from "react";

import { useTheme } from "@/components/providers/theme-provider";
import { THEME_LABELS, type ResolvedTheme } from "@/lib/theme/theme";
import { cn } from "@/lib/utils/cn";

/** The real brand colours of each theme, used to draw its small preview. */
const swatches = {
  dark: {
    canvas: "#080E13",
    surface: "#172733",
    elevated: "#1B303D",
    border: "#294451",
    ink: "#EAF5FA",
    inkMuted: "#718A98",
    accent: "#6DAEC8",
    highlight: "#C4F2FF",
  },
  light: {
    canvas: "#F3F7FA",
    surface: "#FFFFFF",
    elevated: "#F9FCFE",
    border: "#D5E3EB",
    ink: "#173246",
    inkMuted: "#8499A5",
    accent: "#477F9B",
    highlight: "#9AD8ED",
  },
} as const;

/** A miniature of the app drawn in one theme's own colours, so you can pick by sight. */
function Miniature({ theme }: { theme: ResolvedTheme }) {
  const c = swatches[theme];
  return (
    <div
      className="aspect-[16/10] w-full overflow-hidden rounded-xl p-2.5"
      style={{ background: c.canvas, border: `1px solid ${c.border}` }}
      aria-hidden="true"
    >
      <div className="flex h-full gap-2">
        <div className="flex w-[22%] flex-col gap-1.5 rounded-lg p-1.5" style={{ background: c.surface, border: `1px solid ${c.border}` }}>
          <div className="h-1.5 w-3/4 rounded-full" style={{ background: c.highlight }} />
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="h-1.5 rounded-full" style={{ background: index === 0 ? c.accent : c.border }} />
          ))}
        </div>
        <div className="flex flex-1 flex-col gap-1.5">
          <div className="h-2 w-1/2 rounded-full" style={{ background: c.ink }} />
          <div className="h-1.5 w-1/3 rounded-full" style={{ background: c.inkMuted }} />
          <div className="mt-1 grid flex-1 grid-cols-3 gap-1.5">
            {[0, 1, 2].map((index) => (
              <div
                key={index}
                className="rounded-md"
                style={{
                  background: `linear-gradient(150deg, ${index === 1 ? c.accent : c.elevated}, ${c.surface})`,
                  border: `1px solid ${c.border}`,
                }}
              />
            ))}
          </div>
          <div className="h-3 rounded-full" style={{ background: c.surface, border: `1px solid ${c.border}` }}>
            <div className="h-full w-2/5 rounded-full" style={{ background: c.accent }} />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Two previews that work as a radio group (real radio inputs, so arrow keys
 * move between them). Choosing one sets and saves the theme.
 */
export function ThemePreviewPicker() {
  const { preference, theme, setPreference } = useTheme();
  const groupName = useId();

  return (
    <fieldset>
      <legend className="sr-only">Colour theme</legend>
      <div className="grid gap-4 sm:grid-cols-2">
        {(["dark", "light"] as const).map((value) => {
          const selected = preference === value;
          const label = THEME_LABELS[value];
          return (
            <label key={value} className="group block cursor-pointer">
              <input
                type="radio"
                name={groupName}
                value={value}
                checked={selected}
                onChange={() => setPreference(value)}
                className="peer sr-only"
              />
              <span
                className={cn(
                  "glass block rounded-card p-3 transition-[border-color,box-shadow,transform] duration-300 group-hover:-translate-y-0.5",
                  "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-accent",
                  selected
                    ? "border-accent shadow-[0_0_0_2px_color-mix(in_srgb,var(--accent)_45%,transparent)]"
                    : "group-hover:border-accent/50",
                )}
              >
                <Miniature theme={value} />
                <span className="mt-3 flex items-center justify-between gap-3 px-1">
                  <span>
                    <span className="block text-sm font-bold text-ink">{label.name}</span>
                    <span className="block text-xs text-ink-muted">{label.mode}</span>
                  </span>
                  <span
                    className={cn(
                      "flex size-6 items-center justify-center rounded-full border transition-colors",
                      selected
                        ? "border-transparent bg-[image:var(--btn-bg)] text-[color:var(--btn-ink)]"
                        : "border-border-strong text-transparent",
                    )}
                    aria-hidden="true"
                  >
                    <Check className="size-3.5" />
                  </span>
                </span>
              </span>
            </label>
          );
        })}
      </div>
      {preference === "system" ? (
        <p className="mt-3 text-sm text-ink-muted" role="status">
          Following your device: currently {THEME_LABELS[theme].name}.
        </p>
      ) : null}
    </fieldset>
  );
}
