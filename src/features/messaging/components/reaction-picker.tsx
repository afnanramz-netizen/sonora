"use client";

import { SmilePlus } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { REACTION_EMOJI, REACTION_LABEL } from "@/lib/messaging/reactions";
import { cn } from "@/lib/utils/cn";

/** A small button that opens the row of reactions. Closes on Escape, outside click, or choosing one. */
export function ReactionPicker({ onPick, disabled = false, className }: { onPick: (emoji: string) => void; disabled?: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        aria-label="Add a reaction"
        title="Add a reaction"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex size-8 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-ink/10 hover:text-ink disabled:pointer-events-none disabled:opacity-40"
      >
        <SmilePlus className="size-4" aria-hidden="true" />
      </button>
      {open ? (
        <div id={panelId} role="group" aria-label="Choose a reaction" className="glass-strong absolute bottom-full left-0 z-30 mb-2 flex animate-rise gap-0.5 rounded-full p-1">
          {REACTION_EMOJI.map((emoji) => (
            <button
              key={emoji}
              type="button"
              aria-label={REACTION_LABEL[emoji]}
              title={REACTION_LABEL[emoji]}
              onClick={() => {
                setOpen(false);
                onPick(emoji);
              }}
              className="inline-flex size-9 items-center justify-center rounded-full text-lg transition-transform hover:scale-125 hover:bg-ink/10 focus-visible:scale-125"
            >
              <span aria-hidden="true">{emoji}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
