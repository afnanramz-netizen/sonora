"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

import { useReleaseDialog } from "@/components/ui/use-release-dialog";

/** A dialog on the browser's own <dialog>: it traps focus, closes on Escape and hands the focus back. */
export function AdminModal({ open, onClose, title, description, children }: { open: boolean; onClose: () => void; title: string; description?: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const noteId = useId();
  // A page that Next.js hides must not keep a modal open, or nothing else could be clicked.
  useReleaseDialog(ref);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="cr-dialog"
      aria-labelledby={titleId}
      aria-describedby={description ? noteId : undefined}
      // A "close" announced while the dialog is open again is stale: it is the echo of React (in development) opening, closing and
      // re-opening a modal that was mounted already open. Only a close that leaves it closed means the person closed it.
      onClose={() => {
        if (!ref.current?.open) onClose();
      }}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
    >
      <h2 id={titleId} className="text-lg font-semibold">
        {title}
      </h2>
      {description ? (
        <p id={noteId} className="mt-2 text-sm leading-6 text-[var(--cr-muted)]">
          {description}
        </p>
      ) : null}
      <div className="mt-5">{children}</div>
    </dialog>
  );
}
