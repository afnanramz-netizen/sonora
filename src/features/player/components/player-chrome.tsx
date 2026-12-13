"use client";

import { useCallback, useState } from "react";

import { useSonoraPlayer } from "../player-provider";

import { PlayerBar } from "./player-bar";
import { QueueSheet } from "./queue-sheet";
import { VideoDock } from "./video-dock";

/** Everything the player draws: the bar, YouTube's video window and the queue panel. */
export function PlayerChrome() {
  const [open, setOpen] = useState(false);
  const { current } = useSonoraPlayer();
  const close = useCallback(() => setOpen(false), []);
  // A panel for a queue that no longer exists closes itself.
  const sheetOpen = open && current !== null;

  return (
    <>
      <PlayerBar onOpenQueue={() => setOpen(true)} />
      <QueueSheet open={sheetOpen} onClose={close} />
      <VideoDock sheetOpen={sheetOpen} />
    </>
  );
}
