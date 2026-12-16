"use client";

import dynamic from "next/dynamic";

import { useHoverState } from "../hooks/use-interaction";
import { usePointerEnhancements } from "../hooks/use-pointer-enhancements";
import { useUniverseRooms } from "../hooks/use-universe-rooms";

/** Loaded only when a room is first opened: the join, cover and create-room code stay out of the first download. */
const RoomPanel = dynamic(() => import("./room-panel"), { ssr: false });
/** Loaded only for a real mouse: phones and tablets never download the pointer or the magnetic buttons. */
const UniverseCursor = dynamic(() => import("./universe-cursor").then((module) => module.UniverseCursor), { ssr: false });

export function RoomPanelSlot() {
  const { selected } = useHoverState();
  return selected ? <RoomPanel /> : null;
}

export function UniverseCursorSlot() {
  return usePointerEnhancements() ? <UniverseCursor /> : null;
}

/** The small print under the scene: what the figures are, for this viewer. */
export function SceneNote() {
  const { snapshot } = useUniverseRooms();
  return (
    <p className="mx-auto mt-2 text-center text-xs leading-5 text-ink-faint">
      {snapshot.viewer === "member"
        ? "Figures stand for the host, co-hosts and your friends in the room shown. Covers are placeholders. Music plays through YouTube and Spotify."
        : "Example scene: figures and covers are placeholders, not real people or music. Music plays through YouTube and Spotify. No ads, no tracking."}
    </p>
  );
}
