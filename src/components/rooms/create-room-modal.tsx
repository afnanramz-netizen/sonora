"use client";

import { Radio } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type FormEvent } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";
import { FilterChips } from "@/components/ui/filter-chips";
import { FormAlert } from "@/components/ui/form-alert";
import { Modal } from "@/components/ui/modal";
import { TextField } from "@/components/ui/text-field";
import { createRoomAction } from "@/features/live-rooms/actions";
import { CoverPicker } from "@/features/live-rooms/components/cover-picker";
import { RoomOptionsFields, type RoomOptionValues } from "@/features/live-rooms/components/room-options-fields";
import { SourcePicker } from "@/features/live-rooms/components/source-picker";
import { uploadRoomCover } from "@/features/live-rooms/cover-upload";
import {
  checkRoomSource,
  getSourceCapabilities,
  type MusicSourceId,
} from "@/lib/music/sources/capabilities";
import { DEFAULT_INVITE_POLICY, ROOM_CAPACITY_DEFAULT } from "@/lib/rooms/settings";
import { createLiveRoomSchema } from "@/lib/validation/rooms";
import { firstErrors } from "@/lib/validation/forms";
import { parseInput } from "@/lib/validation/parse";
import { ROOM_CATEGORIES, type RoomCategory } from "@/types/content";
import { attempt } from "@/lib/actions/attempt";

/**
 * "Create a room" dialog. This makes a REAL room in the database: the host
 * chooses its name, picture, description, size, privacy, who may invite and music
 * source, and is taken into it. Friends are invited from inside the room.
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
  const [source, setSource] = useState<MusicSourceId>("spotify");
  const [options, setOptions] = useState<RoomOptionValues>({
    description: "",
    maxMembers: ROOM_CAPACITY_DEFAULT,
    invitePolicy: DEFAULT_INVITE_POLICY,
    linksEnabled: true,
    modsCanRemove: true,
    isPrivate: true,
    tags: [],
  });
  const [cover, setCover] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  // A stable id for the cover preview's generated artwork before the room exists.
  const previewId = useId();
  const mustBePrivate = getSourceCapabilities(source).roomVisibility === "private_only";

  function chooseSource(next: MusicSourceId) {
    setSource(next);
    // A source that is private-only switches the room to private, and says so.
    if (getSourceCapabilities(next).roomVisibility === "private_only") setOptions((current) => ({ ...current, isPrivate: true }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const values = {
      name,
      category,
      source,
      isPrivate: mustBePrivate ? true : options.isPrivate,
      description: options.description,
      maxMembers: options.maxMembers,
      invitePolicy: options.invitePolicy,
      linksEnabled: options.linksEnabled,
      modsCanRemove: options.modsCanRemove,
      tags: options.tags ?? undefined,
    };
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
      const result = await attempt(() => createRoomAction(parsed.data));
      if (!result.ok) {
        setErrors(firstErrors(result.error.fieldErrors ?? {}));
        setFormError(result.error.message);
        return;
      }
      const roomId = result.data.roomId;
      let coverNote: string | null = null;
      if (cover) {
        // The room exists now, so its folder can take the picture. A failed upload does not undo the room.
        const uploaded = await uploadRoomCover(roomId, cover);
        if (!uploaded.ok) coverNote = uploaded.message;
      }
      setName("");
      setCover(null);
      onClose();
      toast(
        coverNote
          ? { title: `“${parsed.data.name}” is ready`, description: `The picture was not saved: ${coverNote} You can add it in the room's settings.`, tone: "warning" }
          : { title: `“${parsed.data.name}” is ready`, description: "Invite your friends from inside the room.", tone: "success" },
      );
      router.push(`/rooms/${roomId}`);
    });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create a room"
      description="Name your room, choose where its music comes from and who can join. You can change everything but the music source later."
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

        <CoverPicker roomId={previewId} currentUrl={null} file={cover} removing={false} onFile={setCover} onRemove={() => setCover(null)} error={errors.cover} />

        <RoomOptionsFields values={options} onChange={(patch) => setOptions((current) => ({ ...current, ...patch }))} errors={errors} source={source} />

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
