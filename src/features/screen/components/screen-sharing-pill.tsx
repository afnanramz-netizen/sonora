"use client";

import { ScreenShare } from "lucide-react";

import { ownSurfaceLabel } from "@/lib/screen/surface";

import { useScreenSnapshot } from "../hooks/use-screen";
import type { ScreenController } from "../screen-controller";

/**
 * A small reminder, on EVERY page, for as long as this person is sharing their
 * screen. Nobody should ever share without a visible sign of it (the browser shows
 * its own too, but it may be on another tab). Stop is always one press away.
 */
export function ScreenSharingPill({ controller }: { controller: ScreenController }) {
  const { screen } = useScreenSnapshot(controller);
  if (screen.presenter.phase !== "sharing") return null;
  const watching = screen.presenter.viewers.filter((viewer) => viewer.status === "connected").length;
  return (
    <div
      role="status"
      className="glass-strong sn-voice-rise fixed inset-x-0 top-[3.9rem] z-[70] mx-auto flex w-fit max-w-[calc(100vw-1.5rem)] items-center gap-2 rounded-full py-1 pr-1 pl-3.5 text-xs font-semibold text-ink shadow-lg lg:top-3"
    >
      <ScreenShare className="size-4 shrink-0 text-danger" aria-hidden="true" />
      <span className="min-w-0 truncate">
        You are sharing {ownSurfaceLabel(screen.presenter.surface)}
        {watching > 0 ? ` · ${watching} watching` : ""}
      </span>
      <button
        type="button"
        onClick={() => void controller.stopSharing()}
        className="shrink-0 rounded-full bg-danger/15 px-3 py-1.5 text-danger transition-colors hover:bg-danger/25"
      >
        Stop sharing
      </button>
    </div>
  );
}
