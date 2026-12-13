"use client";

import { useId } from "react";

import { Badge } from "@/components/ui/badge";
import {
  listSourceCapabilities,
  type MusicSourceId,
} from "@/lib/music/sources/capabilities";
import { cn } from "@/lib/utils/cn";

/**
 * Where will this room's music come from? The host decides once, when the room
 * is made, and sees up front what each source can and cannot do. A source that
 * is not available yet is shown but cannot be chosen.
 */
export function SourcePicker({
  value,
  onChange,
  error,
}: {
  value: MusicSourceId;
  onChange: (value: MusicSourceId) => void;
  error?: string;
}) {
  const name = useId();
  const errorId = useId();

  return (
    <fieldset aria-describedby={error ? errorId : undefined}>
      <legend className="mb-1 text-sm font-semibold text-ink">Music source</legend>
      <p className="mb-3 text-sm leading-5 text-ink-muted">
        Chosen once and fixed for the life of the room, so everyone knows what they are joining.
      </p>
      <div className="grid gap-2.5">
        {listSourceCapabilities().map((source) => {
          const selected = source.id === value;
          const disabled = source.availability !== "available";
          return (
            <label key={source.id} className={cn("group block", disabled ? "cursor-not-allowed" : "cursor-pointer")}>
              <input
                type="radio"
                name={name}
                value={source.id}
                checked={selected}
                disabled={disabled}
                onChange={() => onChange(source.id)}
                className="peer sr-only"
              />
              <span
                className={cn(
                  "glass block rounded-control p-3.5 transition-[border-color,background-color] duration-200",
                  "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent",
                  selected ? "border-accent bg-accent/10" : !disabled && "group-hover:border-accent/50",
                  disabled && "opacity-70",
                )}
              >
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span
                    className={cn(
                      "flex size-[18px] shrink-0 items-center justify-center rounded-full border-2",
                      selected ? "border-accent-text" : "border-border-strong",
                    )}
                    aria-hidden="true"
                  >
                    {selected ? <span className="size-2 rounded-full bg-accent-text" /> : null}
                  </span>
                  <span className="text-sm font-semibold text-ink">{source.label}</span>
                  <Badge tone={disabled ? "pending" : "neutral"}>
                    {disabled ? "Coming soon" : source.modeLabel}
                  </Badge>
                </span>
                <span className="mt-1.5 block text-xs leading-5 text-ink-muted">{source.summary}</span>
                {selected || disabled ? (
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-5 text-ink-muted">
                    {source.limitations.map((limitation) => (
                      <li key={limitation}>{limitation}</li>
                    ))}
                  </ul>
                ) : null}
              </span>
            </label>
          );
        })}
      </div>
      {error ? (
        <p id={errorId} role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
