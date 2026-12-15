"use client";

import { Search, X } from "lucide-react";
import { useId, type FormEvent } from "react";

import { cn } from "@/lib/utils/cn";

/**
 * Controlled search field with a clear button. `onSubmit` is optional: lists
 * filter live as you type, and a global search can navigate on Enter.
 */
export function SearchBar({
  value,
  onChange,
  onSubmit,
  placeholder = "Search music, artists, or rooms...",
  label = "Search",
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: (value: string) => void;
  placeholder?: string;
  label?: string;
  className?: string;
}) {
  const inputId = useId();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit?.(value);
  }

  return (
    <form
      role="search"
      onSubmit={handleSubmit}
      className={cn(
        "glass field-edge flex h-12 items-center gap-3 rounded-full px-5 transition-[border-color,box-shadow] duration-200",
        "focus-within:border-accent focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_25%,transparent)]",
        className,
      )}
    >
      <Search className="size-[18px] shrink-0 text-ink-faint" aria-hidden="true" />
      <label htmlFor={inputId} className="sr-only">
        {label}
      </label>
      <input
        id={inputId}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-faint [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="-mr-2 flex size-8 shrink-0 items-center justify-center rounded-full text-ink-faint transition-colors hover:bg-ink/10 hover:text-ink"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      ) : null}
    </form>
  );
}
