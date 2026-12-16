import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { stagePeople, stagePlaying, type StageMember } from "@/features/universe/room-stage/stage-people";
import { hasProfile } from "@/features/universe/interaction/targets";
import { STAGE_LAYOUT, cameraDistance } from "@/features/universe/layout";
import { FIGURE_LIMIT, identityFor } from "@/features/universe/rooms/adapter";

const member = (id: string, role: StageMember["role"], joinedAt: string): StageMember => ({ userId: id, role, username: `user_${id}`, displayName: `Person ${id}`, avatarUrl: null, joinedAt });
const MEMBERS = [member("c", "member", "2026-12-03T10:00:00Z"), member("h", "host", "2026-12-05T10:00:00Z"), member("m", "co_host", "2026-12-04T10:00:00Z"), member("a", "member", "2026-12-01T10:00:00Z"), member("b", "member", "2026-12-02T10:00:00Z")];

describe("who stands in a room's 3D scene", () => {
  it("only members who are here now, host first, then co-hosts, then by who joined first", () => {
    const people = stagePeople(MEMBERS, new Set(["a", "h", "m", "c"]), true, 8);
    expect(people.map((person) => person.id)).toEqual(["h", "m", "a", "c"]);
    expect(people.map((person) => person.relation)).toEqual(["host", "moderator", "member", "member"]);
    expect(people.every((person) => person.online === true && hasProfile(person))).toBe(true);
  });

  it("draws nobody when nobody is here, and never someone who is not a member", () => {
    expect(stagePeople(MEMBERS, new Set(), true, 8)).toEqual([]);
    expect(stagePeople(MEMBERS, new Set(["stranger", "a"]), true, 8).map((person) => person.id)).toEqual(["a"]);
  });

  it("claims nobody's presence while the live connection is down", () => {
    const people = stagePeople(MEMBERS, new Set(["a"]), false, 8);
    expect(people).toHaveLength(5);
    expect(people.every((person) => person.online === null)).toBe(true);
  });

  it("never draws more figures than the environment has places", () => {
    const many = Array.from({ length: 30 }, (_, i) => member(`x${i}`, "member", `2026-12-01T10:${String(i).padStart(2, "0")}:00Z`));
    const everyone = new Set(many.map((entry) => entry.userId));
    for (const identity of ["midnight", "pulse", "lounge"] as const) expect(stagePeople(many, everyone, true, FIGURE_LIMIT[identity])).toHaveLength(FIGURE_LIMIT[identity]);
  });
});

describe("whether the scene may look like it is playing", () => {
  const playing = { status: "playing" as const, queueItemId: "q1" };
  it("follows a YouTube room's shared playback, and only while connected", () => {
    expect(stagePlaying("youtube", playing, true)).toBe(true);
    expect(stagePlaying("youtube", { status: "paused", queueItemId: "q1" }, true)).toBe(false);
    expect(stagePlaying("youtube", playing, false)).toBe(false);
    expect(stagePlaying("youtube", { status: "playing", queueItemId: null }, true)).toBe(false);
    expect(stagePlaying("youtube", null, true)).toBe(false);
  });

  it("is never tied to Spotify, where each listener plays on their own account", () => {
    expect(stagePlaying("spotify", playing, true)).toBeNull();
    expect(stagePlaying("sonora", playing, true)).toBeNull();
  });
});

describe("the stage in the room page", () => {
  const view = readFileSync("src/features/live-rooms/components/live-room-view.tsx", "utf8");
  const stage = readFileSync("src/features/universe/room-stage/room-stage.tsx", "utf8");
  const scene = readFileSync("src/components/three/universe/room-stage-scene.tsx", "utf8");

  it("is fed by the page's own members, presence and playback, and opens no connection of its own", () => {
    expect(view).toContain("stagePeople(members, onlineIds, presenceLive, FIGURE_LIMIT[stageIdentity])");
    expect(view).toContain("stagePlaying(room.source, playback, presenceLive)");
    for (const file of [stage, scene]) expect(file).not.toMatch(/supabase|useRoomLive|useRoomSession|\.channel\(|fetch\(/);
  });

  it("sits in the header only: the player, queue and chat are outside it and never covered", () => {
    const header = view.slice(view.indexOf('aria-labelledby="room-title"'), view.indexOf("</section>"));
    expect(header).toContain("<RoomStage");
    expect(header).not.toMatch(/YouTubeRoom|SpotifyRoom|RoomChatCard|VoicePanel|ScreenPanel/);
    expect(view.indexOf('id="room-music"')).toBeGreaterThan(view.indexOf("</section>"));
    expect(stage).not.toMatch(/position:\s*fixed|className="[^"]*\bfixed\b/);
  });

  it("uses the same environment rule as the universe, and frames one room", () => {
    expect(view).toContain("identityFor({ category: room.category, tags: community?.tags ?? [] })");
    expect(identityFor({ category: "Party", tags: [] })).toBe("pulse");
    expect(STAGE_LAYOUT.rooms.midnight).toEqual(STAGE_LAYOUT.rooms.pulse);
    // A wide header is fitted by its height; the room must not shrink as the header gets wider.
    expect(cameraDistance(STAGE_LAYOUT, 2.8, 0.06)).toBe(cameraDistance(STAGE_LAYOUT, 2.2, 0.06));
  });

  it("puts no provider artwork into 3D and loads no pictures from elsewhere", () => {
    for (const file of [stage, scene]) expect(file).not.toMatch(/scdn\.co|ytimg\.com|TextureLoader|useLoader|coverUrl/);
  });
});
