"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

import { useReleaseDialog } from "./use-release-dialog";

/**
 * A full-height panel that slides in from the right (the mobile menu). Built
 * on <dialog>, like Modal, so focus handling, Escape and the inert background
 * come from the browser.
 */
export function Drawer({
  open,
  onClose,
  title,
  children,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  className?: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [closing, setClosing] = useState(false);
  const titleId = useId();
  // Never leave the menu open as a modal when the page is left (see the hook).
  useReleaseDialog(dialogRef);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) dialog.showModal();
      // eslint-disable-next-line react-hooks/set-state-in-effect -- resets the exit animation flag when reopened
      setClosing(false);
      document.documentElement.style.overflow = "hidden";
      return () => {
        document.documentElement.style.overflow = "";
      };
    }

    if (dialog.open) {
      setClosing(true);
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const timer = window.setTimeout(
        () => {
          dialog.close();
          setClosing(false);
        },
        reduce ? 0 : 200,
      );
      return () => window.clearTimeout(timer);
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="sn-drawer"
      data-closing={closing}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
    >
      <div
        className={cn(
          "sn-drawer-panel glass-strong absolute inset-y-3 right-3 flex w-[min(22rem,calc(100vw-1.5rem))] flex-col rounded-panel p-5",
          className,
        )}
      >
        <div className="flex items-center justify-between">
          <h2 id={titleId} className="text-sm font-semibold tracking-[0.2em] text-ink-muted uppercase">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="flex size-11 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-ink/10 hover:text-ink"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        <div className="mt-4 flex min-h-0 flex-1 flex-col overflow-y-auto">{children}</div>
      </div>
    </dialog>
  );
}
