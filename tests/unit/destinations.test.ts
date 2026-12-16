import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { FRIEND_FIGURES, friendFigures, friendsCaption } from "@/features/universe/destinations/destination-data";
import { createRotation, move, press } from "@/features/universe/interaction/rotation";
import { createInteractionStore } from "@/features/universe/interaction/store";
import { choose, hasProfile, sameTarget, targetName } from "@/features/universe/interaction/targets";
import { DESTINATION_LAYOUT, STAGE_LAYOUT } from "@/features/universe/layout";

const friend = (i: number) => ({ userId: `id-${i}`, username: `user_${i}`, displayName: `Friend ${i}`, avatarUrl: null, friendshipId: `f-${i}`, since: "2026-12-01T10:00:00Z" });

describe("friends in the ring", () => {
  it("are the real friends, in the page's order, and never more than the ring holds", () => {
    const figures = friendFigures(Array.from({ length: 12 }, (_, i) => friend(i)));
    expect(figures).toHaveLength(FRIEND_FIGURES);
    expect(figures[0]).toMatchObject({ id: "id-0", name: "Friend 0", username: "user_0", relation: "friend" });
    expect(figures.every(hasProfile)).toBe(true);
    expect(friendFigures([])).toEqual([]);
    // Nothing about being online or listening is ever attached: the page does not know it.
    expect(JSON.stringify(figures)).not.toMatch(/online|listening/);
  });

  it("are counted truthfully in the caption", () => {
    expect(friendsCaption(0, 0)).toBe("No friends yet");
    expect(friendsCaption(1, 0)).toBe("1 friend");
    expect(friendsCaption(12, 1)).toBe("12 friends · 1 request waiting");
    expect(friendsCaption(0, 3)).toBe("No friends yet · 3 requests waiting");
  });
});

describe("pointing in a destination", () => {
  it("knows a shelf by its name", () => {
    const liked = { kind: "spot", id: "liked" } as const;
    expect(targetName(liked)).toBe("spot:liked");
    expect(sameTarget(liked, { kind: "spot", id: "liked" })).toBe(true);
    expect(sameTarget(liked, { kind: "spot", id: "albums" })).toBe(false);
    expect(choose([{ target: liked, distance: 9 }, { target: { kind: "spot", id: "albums" }, distance: 7 }])).toEqual({ kind: "spot", id: "albums" });
  });

  it("turns only a little, so panels and shelves keep facing the visitor", () => {
    const store = createInteractionStore(0.4);
    const hold = press(store.rotations.core, 0, 0, 0);
    move(store.rotations.core, hold, 900, 0, 16);
    expect(store.rotations.core.angle).toBe(0.4);
    // The home page's music core still turns freely.
    expect(createInteractionStore().rotations.core.limit).toBe(Number.POSITIVE_INFINITY);
    expect(createRotation().limit).toBeLessThan(1);
  });

  it("frames a destination closer than a room", () => {
    expect(DESTINATION_LAYOUT.spanHeight).toBeLessThan(STAGE_LAYOUT.spanHeight);
  });
});

describe("the three destination pages", () => {
  const read = (path: string) => readFileSync(path, "utf8");
  const stage = read("src/features/universe/destinations/destination-stage.tsx");
  const scene = read("src/components/three/universe/destination-scene.tsx");

  it("each feed their band from data the page already has", () => {
    const friends = read("src/features/friends/components/friends-view.tsx");
    expect(friends).toContain("people={friendFigures(overview.friends)}");
    expect(friends).toContain("friendsCaption(overview.friends.length, overview.incoming.length)");
    expect(friends).toContain("onCore={() => setAdding(true)}");
    const library = read("src/features/library/components/library-home.tsx");
    expect(library).toContain("onSpot={(id) => setTab(id as LibraryTab)}");
    expect(library).toContain("active={tab}");
    expect(read("src/features/music-search/components/search-home.tsx")).toContain('<DestinationStage kind="discover"');
  });

  it("make no request and open no connection of their own, and put no provider artwork in 3D", () => {
    for (const file of [stage, scene, read("src/features/universe/destinations/destination-data.ts")]) {
      expect(file).not.toMatch(/supabase|fetch\(|\.rpc\(|\.channel\(|scdn\.co|ytimg\.com|TextureLoader|useLoader/);
    }
  });

  it("point to each other: every band links the other two places and marks its own", () => {
    for (const href of ["/discover", "/friends", "/library"]) expect(stage).toContain(`href: "${href}"`);
    expect(stage).toContain('aria-current="page"');
  });

  it("claim no activity: no listening, online or trending words come from the band", () => {
    expect(stage + scene).not.toMatch(/listening now|online now|trending|popular/i);
  });
});
