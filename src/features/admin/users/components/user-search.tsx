"use client";

import { Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/** The search box. It asks the server after you stop typing (and at once on Enter): nothing is searched in the browser. */
export function UserSearch({ initial, canEmail, onSearch }: { initial: string; canEmail: boolean; onSearch: (q: string) => void }) {
  const [value, setValue] = useState(initial);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(onSearch);
  useEffect(() => {
    latest.current = onSearch;
  });
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const change = (next: string) => {
    setValue(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => latest.current(next.trim()), 350);
  };
  const hint = canEmail ? "Search by name, username or email" : "Search by name or username";
  return (
    <form
      role="search"
      className="relative"
      onSubmit={(event) => {
        event.preventDefault();
        window.clearTimeout(timer.current);
        latest.current(value.trim());
      }}
    >
      <label htmlFor="user-search" className="sr-only">
        {hint}
      </label>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--cr-faint)]" aria-hidden="true" />
      <input id="user-search" type="search" value={value} onChange={(event) => change(event.target.value)} maxLength={100} placeholder={hint} autoComplete="off" spellCheck={false} className="cr-input !min-h-10 !pr-9 !pl-9 text-sm" />
      {value ? (
        <button type="button" aria-label="Clear the search" onClick={() => { setValue(""); window.clearTimeout(timer.current); latest.current(""); }} className="absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 place-items-center rounded-md text-[var(--cr-faint)] hover:bg-[rgb(255_255_255/0.08)] hover:text-[var(--cr-text)]">
          <X className="size-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </form>
  );
}
