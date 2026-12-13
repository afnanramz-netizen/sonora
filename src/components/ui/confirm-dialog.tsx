"use client";

import type { ReactNode } from "react";

import { Button } from "./button";
import { Modal } from "./modal";

/**
 * "Are you sure?" for an action that is hard to undo. Says what will happen,
 * names the action on its button (never just "OK"), and keeps the safe choice first.
 */
export function ConfirmDialog({
  open,
  onClose,
  title,
  description,
  confirmLabel,
  busyLabel,
  cancelLabel = "Cancel",
  busy = false,
  danger = true,
  onConfirm,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  confirmLabel: string;
  busyLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  danger?: boolean;
  onConfirm: () => void;
  children?: ReactNode;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} description={description} size="sm">
      {children ? <div className="mb-5">{children}</div> : null}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Button variant="ghost" onClick={onClose}>
          {cancelLabel}
        </Button>
        <Button variant={danger ? "danger" : "primary"} disabled={busy} onClick={onConfirm}>
          {busy ? (busyLabel ?? "Working…") : confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
