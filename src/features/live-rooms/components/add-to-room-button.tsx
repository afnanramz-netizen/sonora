"use client";

import { DoorOpen } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import type { TrackRef } from "@/lib/library/track-ref";

import { AddToRoomDialog } from "./add-to-room-dialog";

/**
 * A labelled "Add to a room" button for a group of songs from one provider
 * (an album). Single songs use the "…" menu on their row instead, which keeps
 * rows narrow on a phone. The picker is built the first time it is asked for.
 */
export function AddToRoomButton({
  refs,
  title,
  description,
  disabled = false,
}: {
  refs: readonly TrackRef[];
  title: string;
  description?: string;
  disabled?: boolean;
}) {
  const [built, setBuilt] = useState(false);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        disabled={disabled || refs.length === 0}
        aria-haspopup="dialog"
        onClick={() => {
          setBuilt(true);
          setOpen(true);
        }}
      >
        <DoorOpen className="size-4" aria-hidden="true" /> Add to a room
      </Button>
      {built ? <AddToRoomDialog open={open} onClose={() => setOpen(false)} refs={refs} title={title} description={description} /> : null}
    </>
  );
}
