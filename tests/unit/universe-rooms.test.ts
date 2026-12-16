import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { previewFor } from "@/features/universe/components/preview-card";
import { hasProfile } from "@/features/universe/interaction/targets";
import {
  availabilityOf,
  environmentViews,
  FIGURE_LIMIT,
  identityFor,
  INITIAL_ROOMS,
  scenesFor,
  shownRoom,
  statusLine,
  visiblePeople,
  type RoomsState,
} from "@/features/universe/rooms/adapter";
import { createRoomsStore } from "@/features/universe/rooms/rooms-store";
import type { DiscoverPage, DiscoverRoom, PersonView } from "@/lib/rooms/types";

const person = (id: string, name: string): PersonView => ({ id, username: name.toLowerCase().replace(/\W+/g, "_"), displayName: name, avatarUrl: null });
const HOST = person("host-1", "Hana Host");

function room(over: Partial<DiscoverRoom> = {}): DiscoverRoom {
  return {
    id: "room-1",
    name: "A room",
    description: null,
    category: "Music",
    source: "spotify",
    coverUrl: null,
    host: HOST,
    memberCount: 3,
    maxMembers: 20,
    hasSpace: true,
    isMember: false,
    createdAt: "2026-12-10T10:00:00Z",
    tags: [],
    moderators: [],
    listeningNow: 0,
    joinedToday: 0,
    friendsHere: { count: 0, people: [] },
    ...over,
  };
}

const page = (rooms: DiscoverRoom[]): DiscoverPage => ({ rooms, popularTags: [], total: rooms.length, page: 1, pageSize: 12 });
const member = (rooms: DiscoverRoom[]): RoomsState => ({ viewer: "member", phase: "ready", page: page(rooms), failure: null });
const guest: RoomsState = { ...INITIAL_ROOMS, viewer: "guest" };

describe("which environment a real room appears in", () => {
  it("goes by category, and a telling tag wins over the category", () => {
    expect(identityFor(room({ category: "Music" }))).toBe("midnight");
    expect(identityFor(room({ category: "Focus" }))).toBe("midnight");
    expect(identityFor(room({ category: "Chill" }))).toBe("lounge");
    expect(identityFor(room({ category: "Party" }))).toBe("pulse");
    expect(identityFor(room({ category: "Gaming" }))).toBe("pulse");
    expect(identityFor(room({ category: "Music", tags: ["Techno"] }))).toBe("pulse");
    expect(identityFor(room({ category: "Party", tags: ["indie", "acoustic"] }))).toBe("lounge");
    expect(identityFor(room({ category: "Chill", tags: ["road-trip"] }))).toBe("lounge");
  });

  it("puts every room in exactly one environment, in the order the server sent them", () => {
    const rooms = [room({ id: "a", category: "Party" }), room({ id: "b", category: "Music" }), room({ id: "c", category: "Party" }), room({ id: "d", category: "Chill" })];
    const views = environmentViews(member(rooms));
    expect(views.map((view) => view.identity)).toEqual(["midnight", "lounge", "pulse"]);
    expect(views.flatMap((view) => view.rooms.map((entry) => entry.id)).sort()).toEqual(["a", "b", "c", "d"]);
    expect(views.find((view) => view.identity === "pulse")!.rooms.map((entry) => entry.id)).toEqual(["a", "c"]);
  });
});

describe("what a viewer is told", () => {
  it("shows a guest no rooms at all, only the request to sign in", () => {
    const leaked: RoomsState = { ...member([room()]), viewer: "guest" };
    for (const view of environmentViews(leaked)) {
      expect(view.rooms).toEqual([]);
      expect(view.status).toBe("guest");
      expect(statusLine(view)).toBe("Sign in to see rooms");
    }
  });

  it("claims nothing before the viewer is known, and says so while loading or after a failure", () => {
    expect(environmentViews(INITIAL_ROOMS).map(statusLine)).toEqual(["Listening rooms", "Listening rooms", "Listening rooms"]);
    expect(environmentViews({ viewer: "member", phase: "loading", page: null, failure: null })[0]!.status).toBe("loading");
    const failed = environmentViews({ viewer: "member", phase: "failed", page: null, failure: "No." })[0]!;
    expect(failed.status).toBe("failed");
    expect(statusLine(failed)).toBe("Rooms could not be loaded");
  });

  it("counts rooms and listeners from the list, and calls an environment without rooms empty", () => {
    const views = environmentViews(member([room({ id: "a", listeningNow: 2 }), room({ id: "b", listeningNow: 3 }), room({ id: "c", category: "Party" })]));
    expect(statusLine(views[0]!)).toBe("2 rooms · 5 listening now");
    expect(statusLine(views[1]!)).toBe("No open rooms yet");
    expect(statusLine(views[2]!)).toBe("1 room");
  });

  it("knows a room you are in, one with space and a full one", () => {
    expect(availabilityOf(room({ isMember: true, hasSpace: false }))).toBe("member");
    expect(availabilityOf(room({ hasSpace: true }))).toBe("open");
    expect(availabilityOf(room({ hasSpace: false }))).toBe("full");
  });
});

describe("who is drawn in the scene", () => {
  const coHost = person("mod-1", "Cody Cohost");
  const friend = person("friend-1", "Fay Friend");
  const busy = room({
    moderators: [{ person: HOST, role: "host" }, { person: coHost, role: "co_host" }],
    friendsHere: { count: 3, people: [friend, HOST] },
    memberCount: 14,
    listeningNow: 9,
  });

  it("only the host, co-hosts and friends the list names: never a figure per member or per listener", () => {
    const people = visiblePeople(busy, 8);
    expect(people.map((entry) => [entry.name, entry.relation])).toEqual([["Hana Host", "host"], ["Cody Cohost", "moderator"], ["Fay Friend", "friend"]]);
    expect(people.every(hasProfile)).toBe(true);
    expect(visiblePeople(busy, 2)).toHaveLength(2);
  });

  it("gives a member real people (or nobody), a guest the placeholders, and no one before the viewer is known", () => {
    const scenes = scenesFor(member([busy]));
    expect(scenes.find((scene) => scene.identity === "midnight")).toMatchObject({ name: "A room", example: false, listeningNow: 9, members: 14 });
    expect(scenes.map((scene) => scene.people.length)).toEqual([3, 0, 0]);
    for (const scene of scenesFor(guest)) {
      expect(scene.example).toBe(true);
      expect(scene.people.length).toBeGreaterThan(0);
      expect(scene.people.some(hasProfile)).toBe(false);
    }
    expect(scenesFor(INITIAL_ROOMS).map((scene) => scene.people.length)).toEqual([0, 0, 0]);
    expect(FIGURE_LIMIT.lounge).toBe(4);
  });

  it("shows the room picked in the panel, and falls back to the first when that room has gone", () => {
    const rooms = [room({ id: "a", name: "First" }), room({ id: "b", name: "Second" })];
    const view = environmentViews(member(rooms))[0]!;
    expect(shownRoom(view, "b")!.name).toBe("Second");
    expect(shownRoom(view, "gone")!.name).toBe("First");
    expect(scenesFor(member(rooms), { midnight: "b" })[0]!.name).toBe("Second");
  });

  it("names a real person with why you can see them, and offers nothing more", () => {
    const state = member([busy]);
    const preview = previewFor({ kind: "person", room: "midnight", index: 1 }, scenesFor(state), environmentViews(state))!;
    expect(preview).toMatchObject({ title: "Cody Cohost", note: "@cody_cohost", eyebrow: "Co-host · A room" });
    expect(JSON.stringify(preview)).not.toMatch(/online|playing/i);
    expect(previewFor({ kind: "room", room: "lounge" }, scenesFor(state), environmentViews(state))!.eyebrow).toBe("No open rooms yet");
  });
});

describe("the shared room store", () => {
  it("drops the list when the viewer turns out to be a guest, and refreshes only when stale", () => {
    const store = createRoomsStore();
    let reloads = 0;
    store.setViewer("member");
    store.setData({ phase: "ready", page: page([room()]), failure: null }, () => (reloads += 1), 1_000);
    store.refreshIfStale(30_000, 20_000);
    expect(reloads).toBe(0);
    store.refreshIfStale(30_000, 40_000);
    expect(reloads).toBe(1);
    store.setData({ phase: "loading", page: page([room()]), failure: null }, () => (reloads += 1), 41_000);
    store.refreshIfStale(30_000, 90_000);
    expect(reloads).toBe(1); // already loading
    store.setViewer("guest");
    expect(store.get()).toMatchObject({ viewer: "guest", page: null });
    store.refreshIfStale(0, 200_000);
    expect(reloads).toBe(1); // a guest never asks
  });
});

describe("the universe reuses the app's own room system", () => {
  const panel = readFileSync("src/features/universe/components/room-panel.tsx", "utf8");
  const loader = readFileSync("src/features/universe/hooks/use-universe-rooms.tsx", "utf8");

  it("joins with the existing action and creates with the existing dialog", () => {
    expect(panel).toContain('import { joinRoomAction } from "@/features/live-rooms/actions"');
    expect(panel).toContain('import { CreateRoomButton } from "@/components/rooms/create-room-button"');
    expect(panel).not.toMatch(/supabase|\.rpc\(|fetch\(/);
  });

  it("loads rooms with the existing hook, and only for someone signed in", () => {
    expect(loader).toContain('import { useDiscover } from "@/features/live-rooms/hooks/use-discover"');
    expect(loader).toContain('viewer === "member" ? <MemberRooms');
    expect(loader).not.toMatch(/supabase|\.rpc\(/);
  });

  it("keeps the join and cover code out of the first download", () => {
    const hero = readFileSync("src/features/landing/components/hero-section.tsx", "utf8");
    const slots = readFileSync("src/features/universe/components/universe-slots.tsx", "utf8");
    expect(hero).not.toContain("room-panel");
    expect(slots).toContain('dynamic(() => import("./room-panel")');
    expect(slots).toContain('import("./universe-cursor")');
  });
});
