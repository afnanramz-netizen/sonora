"use client";

import { LogOut, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { deleteRoomAction, leaveRoomAction } from "@/features/live-rooms/actions";
import { useOptionalRoomSessionStore } from "@/features/room-session/room-session-provider";
import { attempt } from "@/lib/actions/attempt";

const ITEM = "flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-semibold hover:bg-white/5";

/**
 * The "three dots" on one of your room cards: the host can edit or delete the
 * room, everyone else can leave it. It sits beside the card (not inside it), so
 * the card's shine effect cannot cut the menu off.
 */
export function RoomCardMenu({ roomId, roomName, isHost, isPrivate }: { roomId: string; roomName: string; isHost: boolean; isPrivate: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const session = useOptionalRoomSessionStore();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  // Keyboard use: opening puts the focus on the first choice, arrows move, Escape closes, a press elsewhere closes.
  useEffect(() => {
    const element = root.current;
    if (!open || !element) return;
    const choices = () => [...element.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    choices()[0]?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        element.querySelector<HTMLElement>("button[aria-haspopup]")?.focus();
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const list = choices();
        const at = list.indexOf(document.activeElement as HTMLElement);
        list[(at + (event.key === "ArrowDown" ? 1 : -1) + list.length) % list.length]?.focus();
      }
    };
    const onPress = (event: PointerEvent) => {
      if (!element.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress);
    };
  }, [open]);

  async function confirmAction() {
    setBusy(true);
    const result = await attempt(() => (isHost ? deleteRoomAction({ roomId }) : leaveRoomAction({ roomId })));
    setBusy(false);
    setConfirm(false);
    if (!result.ok) {
      toast({ title: result.error.message, tone: "warning" });
      return;
    }
    // Voice, video and the live connection of this room stop, if it is the one still running.
    if (session?.getEntry()?.roomId === roomId) session.end();
    toast({ title: isHost ? `${roomName} was deleted` : `You left ${roomName}`, tone: "info" });
    router.refresh();
  }

  return (
    <div ref={root} className="absolute top-2 right-2 z-10">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Options for ${roomName}`}
        onClick={() => setOpen((value) => !value)}
        className="grid size-11 place-items-center rounded-full text-ink-muted transition-colors hover:bg-white/10 hover:text-ink"
      >
        <MoreHorizontal className="size-5" aria-hidden="true" />
      </button>
      {open ? (
        <div role="menu" aria-label={`Options for ${roomName}`} className="absolute right-0 mt-1 w-48 rounded-card border border-border-strong bg-surface p-1.5 shadow-2xl">
          {isHost ? (
            <>
              <Link role="menuitem" href={`/rooms/${roomId}?settings=1`} onClick={() => setOpen(false)} className={`${ITEM} text-ink`}>
                <Pencil className="size-4 text-ink-muted" aria-hidden="true" /> Edit room
              </Link>
              <button role="menuitem" type="button" onClick={() => { setOpen(false); setConfirm(true); }} className={`${ITEM} text-danger`}>
                <Trash2 className="size-4" aria-hidden="true" /> Delete room
              </button>
            </>
          ) : (
            <button role="menuitem" type="button" onClick={() => { setOpen(false); setConfirm(true); }} className={`${ITEM} text-danger`}>
              <LogOut className="size-4" aria-hidden="true" /> Leave room
            </button>
          )}
        </div>
      ) : null}
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title={isHost ? `Delete ${roomName}?` : `Leave ${roomName}?`}
        description={
          isHost
            ? "The room, its queue and its chat are removed for everyone in it. This cannot be undone."
            : isPrivate
              ? "This room is private, so you will need a new invitation to come back."
              : "You can join again later while there is space."
        }
        confirmLabel={isHost ? "Delete room" : "Leave room"}
        busyLabel={isHost ? "Deleting…" : "Leaving…"}
        busy={busy}
        onConfirm={() => void confirmAction()}
      />
    </div>
  );
}
