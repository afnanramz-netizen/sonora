"use client";

import { Lock, Radio } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";
import { FilterChips } from "@/components/ui/filter-chips";
import { FormAlert } from "@/components/ui/form-alert";
import { Modal } from "@/components/ui/modal";
import { Switch } from "@/components/ui/switch";
import { TextField } from "@/components/ui/text-field";
import { createRoomAction } from "@/features/live-rooms/actions";
import { SourcePicker } from "@/features/live-rooms/components/source-picker";
import {
  checkRoomSource,
  getSourceCapabilities,
  type MusicSourceId,
} from "@/lib/music/sources/capabilities";
import { createLiveRoomSchema } from "@/lib/validation/rooms";
import { firstErrors } from "@/lib/validation/forms";
import { parseInput } from "@/lib/validation/parse";
import { ROOM_CATEGORIES, type RoomCategory } from "@/types/content";

/**
 * "Create a room" dialog. This makes a REAL room in the database: the host
 * chooses its name, category, privacy and music source, and is taken into it.
 * Friends and invitations by name come later; for now people join with the
 * room's invite link.
 */
export function CreateRoomModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();

  const [name, setName] = useState("");
  const [category, setCategory] = useState<RoomCategory>("Music");
  const [isPrivate, setIsPrivate] = useState(true);
  const [source, setSource] = useState<MusicSourceId>("spotify");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const mustBePrivate = getSourceCapabilities(source).roomVisibility === "private_only";

  function chooseSource(next: MusicSourceId) {
    setSource(next);
    // A source that is private-only switches the room to private, and says so.
    if (getSourceCapabilities(next).roomVisibility === "private_only") setIsPrivate(true);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const values = { name, category, isPrivate: mustBePrivate ? true : isPrivate, source };
    const parsed = parseInput(createLiveRoomSchema, values);
    if (!parsed.ok) {
      setErrors(firstErrors(parsed.error.fieldErrors));
      return;
    }
    const allowed = checkRoomSource(parsed.data.source, parsed.data.isPrivate);
    if (!allowed.ok) {
      setErrors({ source: allowed.message });
      return;
    }
    setErrors({});

    startTransition(async () => {
      const result = await createRoomAction(parsed.data);
      if (!result.ok) {
        setErrors(firstErrors(result.error.fieldErrors ?? {}));
        setFormError(result.error.message);
        return;
      }
      setName("");
      onClose();
      toast({ title: `“${parsed.data.name}” is ready`, description: "Share the invite link to bring people in.", tone: "success" });
      router.push(`/rooms/${result.data.roomId}`);
    });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create a room"
      description="Name your room, choose where its music comes from, and invite people with a link."
      size="lg"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        {formError ? <FormAlert tone="danger">{formError}</FormAlert> : null}

        <TextField
          label="Room name"
          name="room-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Friday night wind-down"
          maxLength={40}
          autoComplete="off"
          icon={<Radio className="size-[18px]" />}
          error={errors.name}
        />

        <div>
          <p className="mb-2 text-sm font-semibold text-ink" id="create-room-category">
            Category
          </p>
          <FilterChips
            label="Room category"
            options={ROOM_CATEGORIES}
            value={category}
            onChange={(value) => setCategory(value as RoomCategory)}
          />
        </div>

        <SourcePicker value={source} onChange={chooseSource} error={errors.source} />

        <div className="glass rounded-control p-4">
          <Switch
            checked={mustBePrivate ? true : isPrivate}
            onCheckedChange={setIsPrivate}
            disabled={mustBePrivate}
            label={
              <span className="inline-flex items-center gap-2">
                <Lock className="size-4" aria-hidden="true" /> Private room
              </span>
            }
            description={
              mustBePrivate
                ? "YouTube rooms are always private: YouTube's terms do not allow a public streaming service built on its player."
                : "Private rooms are only joined with the invite link. Public rooms also appear in the list of open rooms."
            }
          />
        </div>

        <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "Creating…" : "Create room"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
