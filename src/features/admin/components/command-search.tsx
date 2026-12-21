"use client";

import { CornerDownLeft, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { useReleaseDialog } from "@/components/ui/use-release-dialog";
import { cn } from "@/lib/utils/cn";

import { groupsFor } from "../nav";
import type { AdminRole } from "../roles";

/**
 * The search field in the header. It finds the Control Room's own sections (only the ones this role may open), by name or
 * by what they are for. Searching members, rooms and tracks belongs to those sections, which come in later stages: the
 * dialog says so rather than pretending.
 */
export function CommandSearch({ role }: { role: AdminRole }) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const listId = useId();
  useReleaseDialog(ref);

  const items = useMemo(() => groupsFor(role).flatMap((group) => group.sections), [role]);
  const results = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return items;
    return items.filter((item) => {
      const text = `${item.label} ${item.description} ${item.planned.join(" ")}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [items, query]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      input.current?.focus();
    } else if (!open && dialog.open) dialog.close();
  }, [open]);

  // Ctrl or Cmd + K from anywhere, and "/" when not typing in a field.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      if (((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") || (event.key === "/" && !typing && !event.metaKey && !event.ctrlKey)) {
        event.preventDefault();
        setQuery("");
        setIndex(0);
        setOpen(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };
  const active = results[Math.min(index, results.length - 1)];

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setQuery("");
          setIndex(0);
          setOpen(true);
        }}
        aria-label="Search the Control Room"
        aria-keyshortcuts="Control+K Meta+K /"
        className="hidden h-10 w-44 items-center gap-2.5 rounded-xl border border-[var(--cr-line)] bg-[rgb(0_0_0/0.28)] px-3 text-sm text-[var(--cr-faint)] transition-colors hover:border-[var(--cr-line-strong)] hover:text-[var(--cr-muted)] md:flex lg:w-52 xl:w-72"
      >
        <Search className="size-4 shrink-0" aria-hidden="true" />
        <span className="flex-1 text-left">Search…</span>
        <kbd className="rounded-md border border-[var(--cr-line)] px-1.5 py-0.5 font-sans text-[0.6875rem] text-[var(--cr-faint)]">/</kbd>
      </button>
      <button type="button" onClick={() => setOpen(true)} aria-label="Search the Control Room" className="cr-icon-btn md:hidden">
        <Search className="size-[1.125rem]" aria-hidden="true" />
      </button>

      <dialog ref={ref} className="cr-dialog" data-wide aria-label="Search the Control Room" onClose={() => setOpen(false)} onClick={(event) => event.target === ref.current && setOpen(false)}>
        <div className="flex items-center gap-3 border-b border-[var(--cr-line)] px-4">
          <Search className="size-4 shrink-0 text-[var(--cr-faint)]" aria-hidden="true" />
          <input
            ref={input}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") setIndex((current) => Math.min(current + 1, results.length - 1));
              else if (event.key === "ArrowUp") setIndex((current) => Math.max(current - 1, 0));
              else if (event.key === "Enter" && active) go(active.href);
              else return;
              event.preventDefault();
            }}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={active ? `${listId}-${active.href}` : undefined}
            aria-label="Search sections"
            placeholder="Go to a section…"
            autoComplete="off"
            spellCheck={false}
            className="h-14 min-w-0 flex-1 bg-transparent text-base text-[var(--cr-text)] outline-none placeholder:text-[var(--cr-faint)]"
          />
          <kbd className="rounded-md border border-[var(--cr-line)] px-1.5 py-0.5 font-sans text-[0.6875rem] text-[var(--cr-faint)]">Esc</kbd>
        </div>
        <ul id={listId} role="listbox" aria-label="Sections" className="max-h-[22rem] overflow-y-auto p-2">
          {results.length === 0 ? (
            <li className="px-3 py-8 text-center text-sm text-[var(--cr-muted)]" role="presentation">
              No section matches “{query.trim()}”.
            </li>
          ) : (
            results.map((item) => {
              const Icon = item.icon;
              const selected = item === active;
              return (
                <li key={item.href} id={`${listId}-${item.href}`} role="option" aria-selected={selected}>
                  <button type="button" tabIndex={-1} onClick={() => go(item.href)} onPointerMove={() => setIndex(results.indexOf(item))} className={cn("flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2 text-left", selected ? "bg-[var(--cr-accent-soft)]" : "hover:bg-[rgb(255_255_255/0.05)]")}>
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-[var(--cr-line)] bg-[rgb(255_255_255/0.04)] text-[var(--cr-accent-text)]" aria-hidden="true">
                      <Icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{item.label}</span>
                      <span className="block truncate text-xs text-[var(--cr-faint)]">{item.description}</span>
                    </span>
                    {selected ? <CornerDownLeft className="size-4 shrink-0 text-[var(--cr-faint)]" aria-hidden="true" /> : null}
                  </button>
                </li>
              );
            })
          )}
        </ul>
        <p className="border-t border-[var(--cr-line)] px-4 py-3 text-xs leading-5 text-[var(--cr-faint)]">Searching members, rooms and tracks arrives with their sections in later stages.</p>
      </dialog>
    </>
  );
}
