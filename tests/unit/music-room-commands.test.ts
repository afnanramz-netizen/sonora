import { describe, expect, it } from "vitest";

import { resolveRoomCommand, type QueueRef } from "@/lib/music/sources/playback-commands";
import { createInitialPlaybackState, type SyncedPlaybackState } from "@/lib/music/sync";
import { invitePath, isLiveRoomId, parseInviteCode } from "@/lib/rooms/invite";

const NOW = 5_000_000;
const QUEUE: readonly QueueRef[] = [
  { id: "item-1", providerItemId: "dQw4w9WgXcQ" },
  { id: "item-2", providerItemId: "9bZkp7q19f0" },
  { id: "item-3", providerItemId: "kJQP7kiw5Fk" },
];

const idle = createInitialPlaybackState(NOW - 10_000);

function loaded(itemIndex: number, overrides: Partial<SyncedPlaybackState> = {}): SyncedPlaybackState {
  return {
    revision: 4,
    track: { providerId: "youtube", providerTrackId: QUEUE[itemIndex]!.providerItemId },
    status: "playing",
    positionMs: 20_000,
    anchorServerTimeMs: NOW - 5_000,
    updatedBy: "host",
    ...overrides,
  };
}

function resolve(command: Parameters<typeof resolveRoomCommand>[0]["command"], state: SyncedPlaybackState, currentItemId: string | null) {
  return resolveRoomCommand({ command, state, currentItemId, queue: QUEUE, source: "youtube", serverNowMs: NOW, actorId: "host" });
}

describe("resolveRoomCommand: load", () => {
  it("loads a queue item and starts it by default", () => {
    const result = resolve({ type: "load", itemId: "item-2" }, idle, null);
    expect(result).toMatchObject({
      kind: "update",
      queueItemId: "item-2",
      providerItemId: "9bZkp7q19f0",
      state: {
        revision: 1,
        status: "playing",
        positionMs: 0,
        anchorServerTimeMs: NOW,
        updatedBy: "host",
        track: { providerId: "youtube", providerTrackId: "9bZkp7q19f0" },
      },
    });
  });

  it("can load without starting", () => {
    const result = resolve({ type: "load", itemId: "item-1", autoplay: false }, idle, null);
    expect(result).toMatchObject({ kind: "update", state: { status: "paused" } });
  });

  it("rejects an item that is not in the queue any more", () => {
    expect(resolve({ type: "load", itemId: "gone" }, idle, null)).toEqual({
      kind: "rejected",
      message: "That item is no longer in the queue.",
    });
  });
});

describe("resolveRoomCommand: play, pause, seek", () => {
  it("pauses where the video has got to, not where it was loaded", () => {
    const result = resolve({ type: "pause" }, loaded(0), "item-1");
    // 5 s have passed since the anchor, so the saved position is 25 s.
    expect(result).toMatchObject({
      kind: "update",
      queueItemId: "item-1",
      state: { status: "paused", positionMs: 25_000, revision: 5, anchorServerTimeMs: NOW },
    });
  });

  it("plays a paused video from the saved position", () => {
    const paused = loaded(0, { status: "paused", positionMs: 25_000 });
    expect(resolve({ type: "play" }, paused, "item-1")).toMatchObject({
      kind: "update",
      state: { status: "playing", positionMs: 25_000, anchorServerTimeMs: NOW },
    });
  });

  it("seeks", () => {
    expect(resolve({ type: "seek", positionMs: 90_000 }, loaded(0), "item-1")).toMatchObject({
      kind: "update",
      state: { positionMs: 90_000, status: "playing" },
    });
  });

  it("does nothing for a command that changes nothing", () => {
    expect(resolve({ type: "pause" }, loaded(0, { status: "paused" }), "item-1")).toEqual({ kind: "noop" });
    expect(resolve({ type: "play" }, loaded(0), "item-1")).toEqual({ kind: "noop" });
    expect(resolve({ type: "play" }, idle, null)).toEqual({ kind: "noop" });
    expect(resolve({ type: "seek", positionMs: 10 }, idle, null)).toEqual({ kind: "noop" });
  });
});

describe("resolveRoomCommand: next", () => {
  it("moves to the following item in queue order", () => {
    expect(resolve({ type: "next" }, loaded(0), "item-1")).toMatchObject({
      kind: "update",
      queueItemId: "item-2",
      state: { track: { providerTrackId: "9bZkp7q19f0" }, status: "playing", positionMs: 0 },
    });
  });

  it("starts at the first item when nothing is loaded", () => {
    expect(resolve({ type: "next" }, idle, null)).toMatchObject({ kind: "update", queueItemId: "item-1" });
  });

  it("unloads, paused, at the end of the queue", () => {
    expect(resolve({ type: "next" }, loaded(2), "item-3")).toMatchObject({
      kind: "update",
      queueItemId: null,
      providerItemId: null,
      state: { track: null, status: "paused", positionMs: 0, revision: 5, anchorServerTimeMs: NOW },
    });
  });

  it("does nothing at the end of the queue when nothing is loaded", () => {
    expect(resolveRoomCommand({ command: { type: "next" }, state: idle, currentItemId: null, queue: [], source: "youtube", serverNowMs: NOW, actorId: "host" })).toEqual({ kind: "noop" });
  });
});

describe("invite codes", () => {
  const CODE = "0123456789abcdef0123456789abcdef";

  it.each([
    CODE,
    CODE.toUpperCase(),
    `  ${CODE}  `,
    `https://sonora.example/rooms/join/${CODE}`,
    `http://127.0.0.1:3000/rooms/join/${CODE}/`,
    `sonora.example/rooms/join/${CODE}`,
  ])("finds the code in %s", (input) => {
    expect(parseInviteCode(input)).toBe(CODE);
  });

  it.each(["", "short", `${CODE}0`, "https://sonora.example/rooms/join/xyz", "https://sonora.example/other/" + CODE])(
    "rejects %s",
    (input) => {
      expect(parseInviteCode(input)).toBeNull();
    },
  );

  it("builds the link path", () => {
    expect(invitePath(CODE)).toBe(`/rooms/join/${CODE}`);
  });

  it("tells real room ids from the sample rooms", () => {
    expect(isLiveRoomId("3f2b8c1e-5d4a-4b7e-9c1d-2a6f8e0b4c7d")).toBe(true);
    expect(isLiveRoomId("your-room")).toBe(false);
    expect(isLiveRoomId("")).toBe(false);
  });
});
