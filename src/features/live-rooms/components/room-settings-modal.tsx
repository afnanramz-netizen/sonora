"use client";

import { Copy, DoorClosed, KeyRound, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormAlert } from "@/components/ui/form-alert";
import { Modal } from "@/components/ui/modal";
import { TextField } from "@/components/ui/text-field";
import { deleteRoomAction } from "@/features/live-rooms/actions";
import { removeRoomCover, uploadRoomCover } from "@/features/live-rooms/cover-upload";
import { closeRoomAction, retireRoomCodeAction, updateRoomSettingsAction } from "@/features/live-rooms/room-admin-actions";
import { invitePath } from "@/lib/rooms/invite";
import type { RoomSnapshot } from "@/lib/rooms/types";
import { firstErrors } from "@/lib/validation/forms";
import { parseInput } from "@/lib/validation/parse";
import { updateRoomSettingsSchema } from "@/lib/validation/room-admin";

import { CoverPicker } from "./cover-picker";
import { RoomReportsPanel } from "@/features/discovery/components/room-reports-panel";

import { RoomOptionsFields, type RoomOptionValues } from "./room-options-fields";
import { attempt } from "@/lib/actions/attempt";

type Danger = "close" | "delete" | "code" | null;

/**
 * The host's settings: name, picture and the same options as when the room was
 * made (but never the music source). Below them, the actions that end or hand off
 * things, each behind a confirmation that says what it will do.
 */
export function RoomSettingsModal({
  open,
  onClose,
  room,
  inviteCode,
  tags,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  room: RoomSnapshot["room"];
  inviteCode: string | null;
  /** The room's tags, or null when the server has not had the tags update (the field and the reports are then hidden). */
  tags: string[] | null;
  onSaved: () => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(room.name);
  const [options, setOptions] = useState<RoomOptionValues>({
    description: room.description ?? "",
    maxMembers: room.maxMembers,
    invitePolicy: room.invitePolicy,
    linksEnabled: room.linksEnabled,
    modsCanRemove: room.modsCanRemove,
    isPrivate: room.isPrivate,
    tags,
  });
  const [cover, setCover] = useState<File | null>(null);
  const [removingCover, setRemovingCover] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [danger, setDanger] = useState<Danger>(null);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const parsed = parseInput(updateRoomSettingsSchema, { roomId: room.id, name, ...options, tags: options.tags ?? undefined });
    if (!parsed.ok) {
      setErrors(firstErrors(parsed.error.fieldErrors));
      return;
    }
    setErrors({});
    startTransition(async () => {
      const result = await attempt(() => updateRoomSettingsAction(parsed.data));
      if (!result.ok) {
        setErrors(firstErrors(result.error.fieldErrors ?? {}));
        setFormError(result.error.message);
        return;
      }
      let coverProblem: string | null = null;
      if (cover) {
        const uploaded = await uploadRoomCover(room.id, cover);
        if (!uploaded.ok) coverProblem = uploaded.message;
      } else if (removingCover && room.coverUrl) {
        const removed = await removeRoomCover(room.id);
        if (!removed.ok) coverProblem = removed.message;
      }
      onSaved();
      if (coverProblem) {
        setFormError(`Your settings were saved, but the picture was not: ${coverProblem}`);
        return;
      }
      toast({ title: "Room settings saved", tone: "success" });
      onClose();
    });
  }

  function runDanger() {
    const which = danger;
    startTransition(async () => {
      const result =
        which === "close"
          ? await attempt(() => closeRoomAction({ roomId: room.id }))
          : which === "delete"
            ? await attempt(() => deleteRoomAction({ roomId: room.id }))
            : await attempt(() => retireRoomCodeAction({ roomId: room.id }));
      setDanger(null);
      if (!result.ok) {
        setFormError(result.error.message);
        return;
      }
      if (which === "delete") {
        toast({ title: `${room.name} was deleted`, tone: "info" });
        router.push("/rooms");
        router.refresh();
        return;
      }
      toast({ title: which === "close" ? `${room.name} is closed` : "The old invite link is switched off", tone: "info" });
      onSaved();
      if (which === "close") onClose();
    });
  }

  async function copyOldLink() {
    if (!inviteCode) return;
    const link = `${window.location.origin}${invitePath(inviteCode)}`;
    try {
      await navigator.clipboard.writeText(link);
      toast({ title: "Old invite link copied", tone: "success" });
    } catch {
      toast({ title: "Could not copy the link", tone: "warning" });
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Room settings" description="Only the host can change these. Everyone in the room sees the changes." size="lg">
      {room.status === "closed" ? (
        <FormAlert tone="info">This room is closed, so its settings can no longer change. You can still delete it.</FormAlert>
      ) : null}
      {formError && room.status === "closed" ? <FormAlert tone="danger" className="mt-4">{formError}</FormAlert> : null}
      <form onSubmit={save} noValidate className="space-y-5" hidden={room.status === "closed"}>
        {formError && room.status !== "closed" ? <FormAlert tone="danger">{formError}</FormAlert> : null}
        <TextField label="Room name" name="settings-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={40} autoComplete="off" error={errors.name} />
        <CoverPicker
          roomId={room.id}
          currentUrl={room.coverUrl}
          file={cover}
          removing={removingCover}
          onFile={(file) => {
            setCover(file);
            setRemovingCover(false);
          }}
          onRemove={() => {
            setCover(null);
            setRemovingCover(true);
          }}
        />
        <RoomOptionsFields values={options} onChange={(patch) => setOptions((current) => ({ ...current, ...patch }))} errors={errors} source={room.source} />
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save settings"}
          </Button>
        </div>
      </form>

      {tags !== null ? (
        <div className="mt-8">
          <RoomReportsPanel roomId={room.id} />
        </div>
      ) : null}

      <section aria-labelledby="danger-heading" className="mt-8 border-t border-border pt-6">
        <h3 id="danger-heading" className="text-sm font-semibold text-ink">
          Ending or switching things off
        </h3>
        <ul className="mt-4 space-y-3">
          {inviteCode ? (
            <li className="glass flex flex-wrap items-center gap-3 rounded-control p-3">
              <KeyRound className="size-4 shrink-0 text-ink-faint" aria-hidden="true" />
              <p className="min-w-0 flex-1 text-sm text-ink-muted">
                This room still has its <span className="font-semibold text-ink">old permanent invite link</span> from before invitation links. It never expires.
              </p>
              <Button size="sm" variant="secondary" onClick={() => void copyOldLink()}>
                <Copy className="size-4" aria-hidden="true" /> Copy
              </Button>
              <Button size="sm" variant="secondary" disabled={pending} onClick={() => setDanger("code")}>
                Switch off
              </Button>
            </li>
          ) : null}
          {room.status === "open" ? (
            <li className="glass flex flex-wrap items-center gap-3 rounded-control p-3">
              <DoorClosed className="size-4 shrink-0 text-ink-faint" aria-hidden="true" />
              <p className="min-w-0 flex-1 text-sm text-ink-muted">
                <span className="font-semibold text-ink">Close the room.</span> It stays readable for its members, but no one new can join and nothing can be added.
              </p>
              <Button size="sm" variant="danger" disabled={pending} onClick={() => setDanger("close")}>
                Close room
              </Button>
            </li>
          ) : null}
          <li className="glass flex flex-wrap items-center gap-3 rounded-control p-3">
            <Trash2 className="size-4 shrink-0 text-ink-faint" aria-hidden="true" />
            <p className="min-w-0 flex-1 text-sm text-ink-muted">
              <span className="font-semibold text-ink">Delete the room.</span> The room, its queue and its invitations are erased for everyone. This cannot be undone.
            </p>
            <Button size="sm" variant="danger" disabled={pending} onClick={() => setDanger("delete")}>
              Delete room
            </Button>
          </li>
        </ul>
      </section>

      <ConfirmDialog
        open={danger !== null}
        onClose={() => setDanger(null)}
        title={danger === "close" ? "Close this room?" : danger === "delete" ? "Delete this room?" : "Switch off the old invite link?"}
        description={
          danger === "close"
            ? "Pending invitations and links stop working and no one new can join. Members can still leave. This cannot be undone."
            : danger === "delete"
              ? "The room, its queue and its invitations are removed for everyone. This cannot be undone."
              : "Anyone who only has the old link can no longer use it. People already in the room stay."
        }
        confirmLabel={danger === "close" ? "Close room" : danger === "delete" ? "Delete room" : "Switch off link"}
        busy={pending}
        onConfirm={runDanger}
      />
    </Modal>
  );
}
