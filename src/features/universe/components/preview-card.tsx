"use client";

import type { Ref } from "react";

import { Avatar } from "@/components/ui/avatar";
import { hueFromId } from "@/lib/profiles/profile";

import { useHoverState } from "../hooks/use-interaction";
import { hasProfile, type Target } from "../interaction/targets";
import { statusLine, type EnvironmentView } from "../rooms/adapter";
import type { RoomScene, ScenePerson } from "../types";

export interface Preview {
  readonly title: string;
  readonly eyebrow: string;
  readonly note: string;
  /** Set only for someone with a real profile. */
  readonly person?: ScenePerson & { username: string };
}

const RELATION = { host: "Host", moderator: "Co-host", friend: "Your friend", member: "Member" } as const;

/**
 * The words for whatever is pointed at. An environment says what is truly in it. A figure with a profile shows
 * the person's name and why you can see them; a figure without one is called a placeholder and nothing else: no
 * name, no activity, no "online".
 */
const PLACE_NAME = { discover: "Discover", friends: "Friends", library: "Your library" } as const;

export function previewFor(target: Target | null, scenes: readonly RoomScene[], views: readonly EnvironmentView[]): Preview | null {
  if (!target || target.kind === "core" || target.kind === "spot") return null;
  if (target.kind === "place") return { eyebrow: "A place in the universe", title: PLACE_NAME[target.id], note: "An illustration. Click to open the real page." };
  if (target.kind === "album") return { eyebrow: "Placeholder cover", title: "Find music", note: "No real track here. Open Discover to search." };
  const scene = scenes.find((entry) => entry.identity === target.room);
  const view = views.find((entry) => entry.identity === target.room);
  if (!scene || !view) return null;
  if (target.kind === "room") return { eyebrow: statusLine(view), title: view.name, note: view.status === "rooms" ? `Showing ${scene.name}. Click to explore.` : "Click to explore. Drag to turn." };
  const person = scene.people[target.index];
  if (hasProfile(person)) return { eyebrow: `${RELATION[person.relation ?? "friend"]} · ${scene.name}`, title: person.name ?? person.username, note: `@${person.username}`, person };
  return { eyebrow: view.name, title: `Listener place ${target.index + 1}`, note: "A placeholder, not a real person." };
}

/** The small card beside what is pointed at. It only repeats what the panel and buttons offer by keyboard. */
export function PreviewCard({ ref, scenes, views }: { ref: Ref<HTMLDivElement>; scenes: readonly RoomScene[]; views: readonly EnvironmentView[] }) {
  const { hover, selected, dragging } = useHoverState();
  // An opened room already has its panel.
  const preview = hover?.kind === "room" && hover.room === selected ? null : previewFor(dragging ? null : hover, scenes, views);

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
