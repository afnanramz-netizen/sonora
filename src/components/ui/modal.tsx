"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

import { useReleaseDialog } from "./use-release-dialog";

/**
 * A dialog built on the browser's own <dialog>. The browser provides the parts
 * that are easy to get wrong: focus moves into the dialog, Tab stays inside it,
 * the page behind is inert, and Escape closes it. We add the enter/exit
 * animation, a click-outside close and scroll lock.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  size?: "sm" | "md" | "lg";
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [closing, setClosing] = useState(false);
  const titleId = useId();
  const descriptionId = useId();
  // Never leave a pop-up open as a modal when the page is left (see the hook).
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
        reduce ? 0 : 180,
      );
      return () => window.clearTimeout(timer);
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="sn-dialog"
      data-closing={closing}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        // Escape: let our own state close it so the exit animation runs.
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
    >
      <div
        className={cn(
          "sn-dialog-panel glass-strong relative w-[min(92vw,var(--modal-w))] rounded-panel p-6 sm:p-8",
          size === "sm" && "[--modal-w:26rem]",
          size === "md" && "[--modal-w:32rem]",
          size === "lg" && "[--modal-w:44rem]",
        )}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className="absolute top-4 right-4 flex size-10 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-ink/10 hover:text-ink"
        >
          <X className="size-5" aria-hidden="true" />
        </button>
        <h2 id={titleId} className="pr-10 font-display text-3xl text-ink">
          {title}
        </h2>
        {description ? (
          <p id={descriptionId} className="mt-2 text-sm leading-6 text-ink-muted">
            {description}
          </p>
        ) : null}
        <div className="mt-6">{children}</div>
      </div>
    </dialog>
  );
}
