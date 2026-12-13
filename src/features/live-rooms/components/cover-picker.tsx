"use client";

import { ImagePlus, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { COVER_ACCEPT, COVER_INPUT_MAX_BYTES } from "@/lib/rooms/cover-client";

import { RoomCover } from "./room-cover";

/**
 * Choose (or clear) a room's cover picture. This only picks the file and shows a
 * preview; whoever uses it decides when to upload (a new room uploads right
 * after it is created, settings upload on save). Nothing leaves the browser here.
 */
export function CoverPicker({
  roomId,
  currentUrl,
  file,
  removing,
  onFile,
  onRemove,
  error,
}: {
  /** A stable id for the generated fallback artwork. */
  roomId: string;
  currentUrl: string | null;
  file: File | null;
  /** The saved picture will be removed when the form is saved. */
  removing: boolean;
  onFile: (file: File | null) => void;
  onRemove: () => void;
  error?: string;
}) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the preview address belongs to the chosen file and must be dropped with it
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const shown = preview ?? (removing ? null : currentUrl);
  const hasPicture = Boolean(file) || (Boolean(currentUrl) && !removing);

  return (
    <div>
      <label htmlFor={inputId} className="mb-2 block text-sm font-semibold text-ink">
        Cover picture (optional)
      </label>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <RoomCover roomId={roomId} coverUrl={shown} className="aspect-[16/9] w-full rounded-control sm:w-56" />
        <div className="flex flex-wrap gap-2">
          <input
            ref={input}
            id={inputId}
            type="file"
            accept={COVER_ACCEPT}
            className="sr-only"
            onChange={(event) => {
              onFile(event.target.files?.[0] ?? null);
              event.target.value = "";
            }}
          />
          <Button variant="secondary" size="sm" onClick={() => input.current?.click()}>
            <ImagePlus className="size-4" aria-hidden="true" /> {hasPicture ? "Change picture" : "Choose picture"}
          </Button>
          {hasPicture ? (
            <Button variant="ghost" size="sm" onClick={onRemove}>
              <Trash2 className="size-4" aria-hidden="true" /> Remove
            </Button>
          ) : null}
        </div>
      </div>
      <p className={error ? "mt-2 text-sm text-danger" : "mt-2 text-xs leading-5 text-ink-muted"} role={error ? "alert" : undefined}>
        {error ?? `JPEG, PNG or WebP, up to ${Math.round(COVER_INPUT_MAX_BYTES / 1024 / 1024)} MB. It is cropped to a wide frame and shrunk before upload. Anyone who can see the room can see its picture.`}
      </p>
    </div>
  );
}
