"use client";

import { Check, DoorOpen, Loader2, Lock, Plus } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";

import { Button, buttonClasses } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { Modal } from "@/components/ui/modal";
import { addSongsToRoomAction } from "@/features/live-rooms/actions";
import { trackKey, type TrackRef } from "@/lib/library/track-ref";
import { describeAdded, splitRooms, type RoomChoice } from "@/lib/rooms/add-songs";

import { useMyRooms } from "../use-my-rooms";

import { SourceBadge } from "./source-badge";
import { attempt } from "@/lib/actions/attempt";

/**
 * "Add to a room": the member's own rooms, with the ones that can take this
 * song first. A room takes songs from its own music source only, so the others
 * are listed greyed out with the reason instead of hidden. Only the provider
 * and the song's id are saved on the room's queue. Nothing is played here, and
 * a Spotify room never plays in sync: this only shares the queue.
 */
export function AddToRoomDialog({
  open,
  onClose,
  refs,
  title,
  description,
}: {
  open: boolean;
  onClose: () => void;
  /** One song, or several from the same provider (an album). */
  refs: readonly TrackRef[];
  title: string;
  description?: string;
}) {
  const provider = refs[0]?.provider ?? "spotify";
  const single = refs.length === 1;
  const { state, reload, markHeld } = useMyRooms({ item: single && refs[0] ? trackKey(refs[0]) : null, enabled: open });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [done, setDone] = useState<Readonly<Record<string, string>>>({});
  // Said inside the dialog: a message on the page behind it would be hidden by the dialog.
  const [notice, setNotice] = useState<{ tone: "danger" | "info"; text: string } | null>(null);
  const [pending, startWork] = useTransition();

  function add(room: RoomChoice) {
    setBusyId(room.id);
    setNotice(null);
    startWork(async () => {
      const result = await attempt(() => addSongsToRoomAction({ roomId: room.id, refs: refs.map((ref) => ({ provider: ref.provider, providerId: ref.providerId })) }));
      setBusyId(null);
      if (!result.ok) {
        setNotice({ tone: "danger", text: result.error.message });
        return;
      }
      const sentence = describeAdded(room.name, result.data);
      if (result.data.added > 0 || result.data.alreadyThere > 0) {
        markHeld(room.id);
        setDone((current) => ({ ...current, [room.id]: sentence }));
      }
      setNotice({ tone: result.data.notAdded > 0 ? "danger" : "info", text: sentence });
    });
  }

  const { usable, blocked } = state.phase === "ready" ? splitRooms(state.rooms, provider) : { usable: [], blocked: [] };

  return (
    <Modal open={open} onClose={onClose} title="Add to a room" description={description ?? `Choose a room for ${title}.`}>
      {state.phase === "loading" ? (
        <ul aria-busy="true" aria-label="Loading your rooms" className="space-y-2">
          {[0, 1, 2].map((n) => (
            <li key={n} className="h-14 animate-pulse rounded-control bg-ink/10" />
          ))}
        </ul>
      ) : null}

      {state.phase === "failed" ? (
        <FormAlert tone="danger">
          {state.failure}{" "}
          <button type="button" onClick={reload} className="font-semibold underline underline-offset-2">
            Try again
          </button>
        </FormAlert>
      ) : null}

      {state.phase === "ready" ? (
        <div className="space-y-4">
          {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}

          {state.rooms.length === 0 ? (
            <div className="space-y-3">
              <p className="text-sm text-ink-muted">You are not in any listening rooms yet. Create one or join one, then come back to add songs.</p>
              <Link href="/rooms" className={buttonClasses({ size: "sm", variant: "secondary" })}>
                <DoorOpen className="size-4" aria-hidden="true" /> Go to rooms
              </Link>
            </div>
          ) : null}

          {state.rooms.length > 0 && usable.length === 0 ? (
            <p className="text-sm text-ink-muted">None of your rooms can take {provider === "spotify" ? "Spotify" : "YouTube"} songs. Each room uses one music source.</p>
          ) : null}

          {usable.length > 0 ? (
            <ul className="-mr-2 max-h-[45vh] space-y-2 overflow-y-auto pr-2">
              {usable.map((room) => {
                const holds = state.containing.has(room.id) || done[room.id] !== undefined;
                const busy = busyId === room.id;
                return (
                  <li key={room.id} className="glass flex items-center gap-3 rounded-control p-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">{room.name}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
                        <SourceBadge source={room.source} />
                        {room.isPrivate ? (
                          <span className="inline-flex items-center gap-1">
                            <Lock className="size-3" aria-hidden="true" /> Private
                          </span>
                        ) : null}
                        <Link href={`/rooms/${room.id}`} className="font-semibold text-accent-text underline-offset-2 hover:underline">
                          Open room
                        </Link>
                      </div>
                    </div>
                    {holds && single ? (
                      <span className="inline-flex h-10 items-center gap-1.5 px-3 text-[13px] font-semibold text-success">
                        <Check className="size-4" aria-hidden="true" /> In the queue
                      </span>
                    ) : (
                      <Button variant="secondary" size="sm" onClick={() => add(room)} disabled={pending} aria-label={`Add to ${room.name}`}>
                        {busy ? <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : <Plus className="size-4" aria-hidden="true" />}
                        {holds ? "Add again" : "Add"}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : null}

          {blocked.length > 0 ? (
            <div>
              <p className="text-xs font-semibold tracking-[0.14em] text-ink-faint uppercase">Rooms that cannot take this</p>
              <ul className="mt-2 space-y-2">
                {blocked.map(({ room, reason }) => (
                  <li key={room.id} className="rounded-control border border-border p-2.5 opacity-80">
                    <p className="truncate text-sm font-semibold text-ink-muted">{room.name}</p>
                    <p className="mt-0.5 text-xs leading-5 text-ink-muted">{reason}</p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {provider === "spotify" && usable.length > 0 ? (
            <p className="text-xs leading-5 text-ink-muted">
              Spotify rooms share the queue, not the sound: everyone plays on their own Spotify Premium account.
            </p>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}
