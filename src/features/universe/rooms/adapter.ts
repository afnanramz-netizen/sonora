import type { DiscoverPage, DiscoverRoom } from "@/lib/rooms/types";
import type { RoomCategory } from "@/types/content";

import { EXAMPLE_ROOMS } from "../examples";
import type { RoomIdentity, RoomScene, ScenePerson } from "../types";

/**
 * Turns the real public-room list (the same one the Rooms page shows, from `discover_rooms`) into what the
 * universe draws. Pure functions, no fetching. Rules it keeps:
 *  - only what the list really returns is used: no listener is invented and a missing number stays missing;
 *  - from outside a room the only people shown are its host, its co-hosts and your friends there, because that
 *    is all the database tells someone who has not joined;
 *  - a visitor who is not signed in can read no rooms at all, so they get the labelled example scene.
 */
export type Viewer = "unknown" | "guest" | "member";

export interface RoomsState {
  readonly viewer: Viewer;
  readonly phase: "idle" | "loading" | "ready" | "failed";
  readonly page: DiscoverPage | null;
  readonly failure: string | null;
}

export const INITIAL_ROOMS: RoomsState = { viewer: "unknown", phase: "idle", page: null, failure: null };

const HOLDS: Record<RoomIdentity, string> = {
  midnight: "Music and Focus rooms",
  lounge: "Chill rooms",
  pulse: "Party and Gaming rooms",
};

const CATEGORY_IDENTITY: Record<RoomCategory, RoomIdentity> = { Music: "midnight", Focus: "midnight", Chill: "lounge", Party: "pulse", Gaming: "pulse" };

const TAG_IDENTITY: readonly (readonly [RegExp, RoomIdentity])[] = [
  [/^(acoustic|lofi|lo-fi|jazz|folk|unplugged|soul|piano)$/, "lounge"],
  [/^(electronic|edm|house|techno|dance|dnb|trance|rave|club)$/, "pulse"],
  [/^(night|midnight|ambient|sleep|late-night)$/, "midnight"],
];

/** Which of the three environments a room appears in: a telling tag wins, otherwise its category. Visual only. */
export function identityFor(room: Pick<DiscoverRoom, "category" | "tags">): RoomIdentity {
  for (const tag of room.tags) {
    const found = TAG_IDENTITY.find(([pattern]) => pattern.test(tag.toLowerCase()));
    if (found) return found[1];
  }
  return CATEGORY_IDENTITY[room.category] ?? "midnight";
}

export type Availability = "member" | "open" | "full";

export function availabilityOf(room: Pick<DiscoverRoom, "isMember" | "hasSpace">): Availability {
  return room.isMember ? "member" : room.hasSpace ? "open" : "full";
}

/** How many figures each environment has room for. */
export const FIGURE_LIMIT: Record<RoomIdentity, number> = { midnight: 6, pulse: 8, lounge: 4 };

/** The people a non-member may see: host, then co-hosts, then friends who are there. Nobody twice. */
export function visiblePeople(room: Pick<DiscoverRoom, "host" | "moderators" | "friendsHere">, limit: number): ScenePerson[] {
  const seen = new Set<string>();
  const people: ScenePerson[] = [];
  const add = (person: DiscoverRoom["host"], relation: NonNullable<ScenePerson["relation"]>) => {
    if (seen.has(person.id) || people.length >= limit) return;
    seen.add(person.id);
    people.push({ id: person.id, name: person.displayName, username: person.username, avatarUrl: person.avatarUrl, relation });
  };
  add(room.host, "host");
  for (const moderator of room.moderators) if (moderator.role === "co_host") add(moderator.person, "moderator");
  for (const friend of room.friendsHere.people) add(friend, "friend");
  return people;
}

export type EnvironmentStatus = "unknown" | "guest" | "loading" | "failed" | "empty" | "rooms";

export interface EnvironmentView {
  readonly identity: RoomIdentity;
  readonly name: string;
  readonly description: string;
  /** Which kinds of room land here, in words. */
  readonly holds: string;
  readonly status: EnvironmentStatus;
  readonly rooms: readonly DiscoverRoom[];
}

function statusOf(state: RoomsState, rooms: readonly DiscoverRoom[]): EnvironmentStatus {
  if (state.viewer !== "member") return state.viewer;
  if (state.page) return rooms.length > 0 ? "rooms" : "empty";
  return state.phase === "failed" ? "failed" : "loading";
}

/** The three environments, each with the real rooms that belong in it (in the order the server ranked them). */
export function environmentViews(state: RoomsState): EnvironmentView[] {
  const rooms = state.viewer === "member" ? (state.page?.rooms ?? []) : [];
  return EXAMPLE_ROOMS.map((example) => {
    const mine = rooms.filter((room) => identityFor(room) === example.identity);
    return { identity: example.identity, name: example.name, description: example.description, holds: HOLDS[example.identity], status: statusOf(state, mine), rooms: mine };
  });
}

/** One short, true line about an environment, for its button and its hover card. */
export function statusLine(view: EnvironmentView): string {
  switch (view.status) {
    case "unknown":
      return "Listening rooms";
    case "guest":
      return "Sign in to see rooms";
    case "loading":
      return "Finding rooms…";
    case "failed":
      return "Rooms could not be loaded";
    case "empty":
      return "No open rooms yet";
    case "rooms": {
      const listening = view.rooms.reduce((sum, room) => sum + room.listeningNow, 0);
      const count = `${view.rooms.length} ${view.rooms.length === 1 ? "room" : "rooms"}`;
      return listening > 0 ? `${count} · ${listening} listening now` : count;
    }
  }
}

/** The room an environment is showing: the one picked in its panel, else the first. */
export function shownRoom(view: EnvironmentView, pickedId: string | undefined): DiscoverRoom | null {
  return view.rooms.find((room) => room.id === pickedId) ?? view.rooms[0] ?? null;
}

/**
 * What the 3D scene draws. A member sees figures only for real, visible people of the room shown (none in an
 * empty environment). A guest sees the labelled placeholder figures. Until the viewer is known: no figures.
 */
export function scenesFor(state: RoomsState, picked: Partial<Record<RoomIdentity, string>> = {}): RoomScene[] {
  return environmentViews(state).map((view) => {
    const example = EXAMPLE_ROOMS.find((room) => room.identity === view.identity)!;
    const room = shownRoom(view, picked[view.identity]);
    const people = state.viewer === "guest" ? example.people : room ? visiblePeople(room, FIGURE_LIMIT[view.identity]) : [];
    return {
      id: room ? room.id : example.id,
      identity: view.identity,
      name: room ? room.name : view.name,
      description: view.description,
      people,
      listeningNow: room ? room.listeningNow : null,
      members: room ? room.memberCount : null,
      example: state.viewer !== "member",
    };
  });
}
