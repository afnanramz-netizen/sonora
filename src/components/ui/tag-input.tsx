"use client";

import { Plus, X } from "lucide-react";
import { useId, useState, type KeyboardEvent } from "react";

import { cn } from "@/lib/utils/cn";

/**
 * A short list of labels (favourite genres, interests): type one and press
 * Enter or "Add", remove with the × button. Suggestions are one tap away.
 * Everything is a real button, so it works with a keyboard and a screen reader.
 */
export function TagInput({
  label,
  hint,
  items,
  onChange,
  max,
  maxLength = 30,
  suggestions = [],
  error,
}: {
  label: string;
  hint?: string;
  items: string[];
  onChange: (items: string[]) => void;
  max: number;
  maxLength?: number;
  suggestions?: readonly string[];
  error?: string;
}) {
  const id = useId();
  const [draft, setDraft] = useState("");
  const full = items.length >= max;
  const has = (value: string) => items.some((item) => item.toLowerCase() === value.toLowerCase());

  function add(raw: string) {
    const value = raw.trim().slice(0, maxLength);
    if (!value || full || has(value)) {
      setDraft("");
      return;
    }
    onChange([...items, value]);
    setDraft("");
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      add(draft);
    } else if (event.key === "Backspace" && draft === "" && items.length > 0) {
      onChange(items.slice(0, -1));
    }
  }

  const unused = suggestions.filter((suggestion) => !has(suggestion));

  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-sm font-semibold text-ink">
        {label} <span className="font-medium text-ink-faint">({items.length}/{max})</span>
      </label>

      {items.length > 0 ? (
        <ul className="mb-3 flex flex-wrap gap-2" aria-label={`${label}, chosen`}>
          {items.map((item) => (
            <li
              key={item}
              className="inline-flex items-center gap-1 rounded-full border border-accent/35 bg-accent/10 py-1 pr-1 pl-3.5 text-sm font-semibold text-accent-text"
            >
              {item}
              <button
                type="button"
                onClick={() => onChange(items.filter((existing) => existing !== item))}
                aria-label={`Remove ${item}`}
                className="flex size-7 items-center justify-center rounded-full hover:bg-ink/10"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex gap-2">
        <input
          id={id}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
          disabled={full}
          maxLength={maxLength}
          placeholder={full ? `You have reached ${max}` : "Type and press Enter"}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-message`}
          className={cn(
            "glass field-edge h-11 min-w-0 flex-1 rounded-control px-4 text-[15px] text-ink outline-none placeholder:text-ink-faint focus:border-accent focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_25%,transparent)] disabled:opacity-60",
            error && "border-danger/70",
          )}
        />
        <button
          type="button"
          onClick={() => add(draft)}
          disabled={full || draft.trim() === ""}
          className="glass inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold text-ink transition-colors hover:border-accent/60 disabled:pointer-events-none disabled:opacity-50"
        >
          <Plus className="size-4" aria-hidden="true" /> Add
        </button>
      </div>

      {unused.length > 0 && !full ? (
        <ul className="mt-2.5 flex flex-wrap gap-1.5" aria-label={`${label}, suggestions`}>
          {unused.map((suggestion) => (
            <li key={suggestion}>
              <button
                type="button"
                onClick={() => add(suggestion)}
                className="min-h-8 rounded-full border border-border bg-ink/5 px-3 text-xs font-medium text-ink-muted transition-colors hover:border-accent/50 hover:text-ink"
              >
                + {suggestion}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <p
        id={`${id}-message`}
        role={error ? "alert" : undefined}
        className={cn("mt-2 text-xs", error ? "text-sm font-medium text-danger" : "text-ink-faint")}
      >
        {error ?? hint}
      </p>
    </div>
  );
}
