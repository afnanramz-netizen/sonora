"use client";

import { Lock, Radio } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";
import { FilterChips } from "@/components/ui/filter-chips";
import { Modal } from "@/components/ui/modal";
import { Switch } from "@/components/ui/switch";
import { TextField } from "@/components/ui/text-field";
import { useLocalStorageState } from "@/hooks/use-local-storage";
import {
  YOUR_ROOM_STORAGE_KEY,
  defaultYourRoom,
  isYourRoomDraft,
} from "@/lib/mock-data/your-room";
import { YOUR_ROOM_ID } from "@/lib/mock-data/rooms";
import { createRoomFormSchema, firstErrors } from "@/lib/validation/forms";
import { parseInput } from "@/lib/validation/parse";
import { ROOM_CATEGORIES, type RoomCategory } from "@/types/content";

/**
 * "Create a Room" dialog. In Phase 2 it only saves your choices in this
 * browser and opens a sample room that uses them. No room exists on any server.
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
  const [, setDraft] = useLocalStorageState(
    YOUR_ROOM_STORAGE_KEY,
    defaultYourRoom,
    isYourRoomDraft,
  );

  const [name, setName] = useState("");
  const [category, setCategory] = useState<RoomCategory>("Music");
  const [isPrivate, setIsPrivate] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = parseInput(createRoomFormSchema, { name, category, isPrivate });
    if (!result.ok) {
      setErrors(firstErrors(result.error.fieldErrors));
      return;
    }

    setDraft(result.data);
    setErrors({});
    setName("");
    onClose();
    toast({
      title: `“${result.data.name}” created (demo)`,
      description: "A sample room on this device only. Nobody else can join.",
      tone: "success",
    });
    router.push(`/rooms/${YOUR_ROOM_ID}`);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create a room"
      description="Name your room and choose how it feels. This is a demo: it opens a sample room on this device."
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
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

        <div className="glass rounded-control p-4">
          <Switch
            checked={isPrivate}
            onCheckedChange={setIsPrivate}
            label={
              <span className="inline-flex items-center gap-2">
                <Lock className="size-4" aria-hidden="true" /> Private room
              </span>
            }
            description="Only people with the invite link could join (when rooms are live)."
          />
        </div>

        <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Create room</Button>
        </div>
      </form>
    </Modal>
  );
}
