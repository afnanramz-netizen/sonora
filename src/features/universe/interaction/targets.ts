import type { RoomIdentity, ScenePerson } from "../types";

/** Something in the universe the pointer can be on. */
export type Target =
  | { readonly kind: "room"; readonly room: RoomIdentity }
  | { readonly kind: "person"; readonly room: RoomIdentity; readonly index: number }
  | { readonly kind: "album"; readonly index: number }
  /** A named place in a destination scene, such as a shelf of the library. */
  | { readonly kind: "spot"; readonly id: string }
  /** One of the far places of the journey (Discover, Friends, Library) seen from the home universe. */
  | { readonly kind: "place"; readonly id: "discover" | "friends" | "library" }
  | { readonly kind: "core" };

export interface Hit {
  readonly target: Target;
  /** Distance from the camera. */
  readonly distance: number;
}

/**
 * Which one thing the pointer means, when several lie under it. A room is a large, mostly empty volume, so the
 * small things inside or in front of it (a listener, a cover, the core) win over it. The exception: a listener
 * of some other room that lies behind the room you are pointing at is out of sight, and loses.
 */
export function choose(hits: readonly Hit[]): Target | null {
  const nearest = (list: readonly Hit[]) => list.reduce<Hit | null>((best, hit) => (!best || hit.distance < best.distance ? hit : best), null);
  const room = nearest(hits.filter((hit) => hit.target.kind === "room"));
  const detail = nearest(
    hits.filter((hit) => {
      const { target } = hit;
      if (target.kind === "room") return false;
      if (!room || hit.distance <= room.distance) return true;
      return target.kind !== "person" || (room.target as { room: RoomIdentity }).room === target.room;
    }),
  );
  return (detail ?? room)?.target ?? null;
}

export function sameTarget(a: Target | null, b: Target | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind !== b.kind) return false;
  if (a.kind === "room") return a.room === (b as typeof a).room;
  if (a.kind === "person") return a.room === (b as typeof a).room && a.index === (b as typeof a).index;
  if (a.kind === "album") return a.index === (b as typeof a).index;
  if (a.kind === "spot") return a.id === (b as typeof a).id;
  if (a.kind === "place") return a.id === (b as typeof a).id;
  return true;
}

export function targetName(target: Target | null): string {
  if (!target) return "";
  if (target.kind === "room") return `room:${target.room}`;
  if (target.kind === "person") return `person:${target.room}:${target.index}`;
  if (target.kind === "album") return `album:${target.index}`;
  if (target.kind === "spot") return `spot:${target.id}`;
  if (target.kind === "place") return `place:${target.id}`;
  return "core";
}

/** Only a person with a real profile may be offered as one. */
export function hasProfile(person: ScenePerson | undefined): person is ScenePerson & { username: string } {
  return Boolean(person?.username);
}

/** The few words shown beside the pointer. */
export function cursorLabel(state: { hover: Target | null; selected: RoomIdentity | null; dragging: boolean; person?: ScenePerson }): string {
  if (state.dragging) return "Drag to rotate";
  const { hover } = state;
  if (!hover) return "";
  if (hover.kind === "person") return hasProfile(state.person) ? "View profile" : "Preview";
  if (hover.kind === "album") return "Discover";
  if (hover.kind === "core") return "Drag to rotate";
  if (hover.kind === "spot" || hover.kind === "place") return "Open";
  return state.selected === hover.room ? "Drag to rotate" : "Explore room";
}
