"use client";

import { useEffect, useRef } from "react";

import { useToast } from "@/components/providers/toast-provider";
import type { LiveRoomMember } from "@/lib/rooms/types";
import { surfaceLabel } from "@/lib/screen/surface";

import type { PresenterPhase, ScreenShareView, ViewerPhase } from "../engine/types";
import type { ScreenController } from "../screen-controller";
import { useScreenSnapshot } from "./use-screen";

interface Seen {
  share: ScreenShareView | null;
  viewerPhase: ViewerPhase;
  presenterPhase: PresenterPhase;
  watching: ReadonlySet<string>;
}

const sameShare = (a: ScreenShareView | null, b: ScreenShareView | null) => (a === null || b === null ? a === b : a.userId === b.userId && a.sessionId === b.sessionId);

/**
 * The room's screen-sharing events, as short notes: someone started or stopped
 * sharing, the picture came back after a drop, a viewer joined or left (for the
 * presenter), and anything the engine wants said once. Runs in the app shell, so
 * the notes appear on whichever page the person is on.
 */
export function useScreenToasts(controller: ScreenController, members: readonly LiveRoomMember[]) {
  const { screen } = useScreenSnapshot(controller);
  const toast = useToast();
  const seen = useRef<Seen>({ share: null, viewerPhase: "idle", presenterPhase: "idle", watching: new Set() });

  useEffect(() => {
    const before = seen.current;
    const name = (userId: string) => members.find((member) => member.userId === userId)?.displayName ?? "Someone";

    if (!sameShare(before.share, screen.share)) {
      if (screen.share && !screen.share.isMe) {
        toast({ title: `${name(screen.share.userId)} is sharing ${surfaceLabel(screen.share.surface)}`, description: "Open the room and press Watch.", tone: "info" });
      } else if (!screen.share && before.share && !before.share.isMe) {
        toast({ title: `${name(before.share.userId)} stopped sharing`, tone: "info" });
      }
    }

    if (before.viewerPhase === "reconnecting" && screen.viewer.phase === "connected") {
      toast({ title: "Connection to the shared screen restored", tone: "info" });
    }

    const watching = new Set(screen.presenter.viewers.filter((viewer) => viewer.status === "connected").map((viewer) => viewer.userId));
    // Viewers come and go with the share itself; only say so while it keeps running.
    if (before.presenterPhase === "sharing" && screen.presenter.phase === "sharing") {
      for (const userId of watching) if (!before.watching.has(userId)) toast({ title: `${name(userId)} is watching`, tone: "info" });
      for (const userId of before.watching) if (!watching.has(userId)) toast({ title: `${name(userId)} stopped watching`, tone: "info" });
    }

    if (screen.notice) {
      toast({ title: screen.notice, tone: "info" });
      controller.dismissNotice();
    }

    seen.current = { share: screen.share, viewerPhase: screen.viewer.phase, presenterPhase: screen.presenter.phase, watching };
  }, [screen, members, toast, controller]);
}
