"use client";

import type { Ref } from "react";

import { Avatar } from "@/components/ui/avatar";
import { hueFromId } from "@/lib/profiles/profile";

import { EXAMPLE_ROOMS } from "../examples";
import { useHoverState } from "../hooks/use-interaction";
import { hasProfile, type Target } from "../interaction/targets";
import type { RoomScene, ScenePerson } from "../types";

export interface Preview {
  readonly title: string;
  readonly eyebrow: string;
  readonly note: string;
  /** Set only for someone with a real profile. */
  readonly person?: ScenePerson & { username: string };
}

/**
 * The words for whatever is pointed at. A figure without a profile is called a placeholder and nothing else: no
 * name, no activity, no "online". Only a person with a real username is offered a profile.
 */
export function previewFor(target: Target | null, rooms: readonly RoomScene[] = EXAMPLE_ROOMS): Preview | null {
  if (!target || target.kind === "core") return null;
  if (target.kind === "album") return { eyebrow: "Placeholder cover", title: "Find music", note: "No real track here. Open Discover to search." };
  const room = rooms.find((entry) => entry.identity === target.room);
  if (!room) return null;
  if (target.kind === "room") return { eyebrow: room.example ? "Example room" : "Room", title: room.name, note: "Click to explore. Drag to turn." };
  const person = room.people[target.index];
  if (hasProfile(person)) return { eyebrow: room.name, title: person.name ?? person.username, note: `@${person.username}`, person };
  return { eyebrow: room.name, title: `Listener place ${target.index + 1}`, note: "A placeholder, not a real person." };
}

/** The small card beside what is pointed at. It only repeats what the panel and buttons offer by keyboard. */
export function PreviewCard({ ref }: { ref: Ref<HTMLDivElement> }) {
  const { hover, selected, dragging } = useHoverState();
  // An opened room already has its panel.
  const preview = hover?.kind === "room" && hover.room === selected ? null : previewFor(dragging ? null : hover);

  return (
    <div ref={ref} aria-hidden="true" data-universe-preview={preview ? "shown" : "hidden"} className={`pointer-events-none absolute top-0 left-0 z-20 w-56 rounded-card border border-line-strong bg-surface/95 px-4 py-3 text-left shadow-lg transition-opacity duration-200 ${preview ? "opacity-100" : "opacity-0"}`}>
      {preview ? (
        <>
          <p className="text-xs font-semibold text-accent-text">{preview.eyebrow}</p>
          <div className="mt-1 flex items-center gap-2.5">
            {preview.person ? <Avatar name={preview.title} hue={hueFromId(preview.person.id)} src={preview.person.avatarUrl} size="sm" /> : null}
            <p className="font-display text-xl leading-tight text-ink">{preview.title}</p>
          </div>
          <p className="mt-1 text-xs leading-5 text-ink-muted">{preview.note}</p>
          {preview.person ? <p className="mt-1 text-xs font-semibold text-ink">Click to view profile</p> : null}
        </>
      ) : null}
    </div>
  );
}
