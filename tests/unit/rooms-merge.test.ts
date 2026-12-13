import { describe, expect, it } from "vitest";

import { mergeSnapshot, newerPlayback } from "@/lib/rooms/merge";
import { toLivePlayback, toSyncedState } from "@/lib/rooms/mappers";
import type { LivePlayback, RoomSnapshot } from "@/lib/rooms/types";

function playback(revision: number, overrides: Partial<LivePlayback> = {}): LivePlayback {
  return {
    revision,
    queueItemId: "item-1",
    providerItemId: "dQw4w9WgXcQ",
    status: "playing",
    positionMs: 1000,
    anchorServerTimeMs: 5000,
    updatedBy: "host",
    repeatMode: "off",
    ...overrides,
  };
}

function snapshot(serverNowMs: number, queueSize: number, pb: LivePlayback | null): RoomSnapshot {
  return {
    room: {
      id: "r",
      name: "Room",
      description: null,
      coverUrl: null,
      category: "Music",
      isPrivate: true,
      source: "youtube",
      hostId: "host",
      maxMembers: 50,
      invitePolicy: "managers",
      linksEnabled: true,
      modsCanRemove: true,
      status: "open",
      closedAt: null,
      createdAt: "2026-12-13T00:00:00Z",
    },
    viewer: { id: "me", role: "member" },
    members: [],
    queue: Array.from({ length: queueSize }, (_, index) => ({
      id: `q${index}`,
      provider: "youtube" as const,
      providerItemId: "dQw4w9WgXcQ",
      label: null,
      addedBy: null,
      createdAt: "2026-12-13T00:00:00Z",
    })),
    playback: pb,
    events: [],
    inviteCode: null,
    serverNowMs,
  };
}

describe("newerPlayback", () => {
  it("keeps the higher revision", () => {
    expect(newerPlayback(playback(3), playback(4))?.revision).toBe(4);
    expect(newerPlayback(playback(4), playback(3))?.revision).toBe(4);
  });

  it("ignores a repeat of the same revision", () => {
    const current = playback(4, { positionMs: 1 });
    expect(newerPlayback(current, playback(4, { positionMs: 999 }))).toBe(current);
  });

  it("copes with nothing on either side", () => {
    expect(newerPlayback(null, playback(1))?.revision).toBe(1);
    expect(newerPlayback(playback(1), null)?.revision).toBe(1);
    expect(newerPlayback(null, null)).toBeNull();
  });
});

describe("mergeSnapshot", () => {
  it("takes the later read for the lists", () => {
    const merged = mergeSnapshot(snapshot(100, 1, null), snapshot(200, 3, null));
    expect(merged.queue).toHaveLength(3);
  });

  it("does not let an older read overwrite newer lists", () => {
    const merged = mergeSnapshot(snapshot(200, 3, null), snapshot(100, 1, null));
    expect(merged.queue).toHaveLength(3);
  });

  it("never lets an older read move playback backwards", () => {
    // A live message already brought revision 7; a slow read made earlier says revision 5.
    const merged = mergeSnapshot(snapshot(100, 1, playback(7)), snapshot(200, 2, playback(5)));
    expect(merged.playback?.revision).toBe(7);
    expect(merged.queue).toHaveLength(2);
  });
});

describe("row mapping", () => {
  it("reads numbers that arrive as text", () => {
    expect(
      toLivePlayback({
        revision: "12",
        queue_item_id: "i",
        provider_item_id: "dQw4w9WgXcQ",
        status: "playing",
        position_ms: "34000",
        anchor_server_time_ms: "1800000000000",
        updated_by: null,
      }),
    ).toMatchObject({ revision: 12, positionMs: 34000, anchorServerTimeMs: 1_800_000_000_000, status: "playing" });
  });

  it("treats an unknown status as paused", () => {
    expect(
      toLivePlayback({ revision: 1, queue_item_id: null, provider_item_id: null, status: "weird", position_ms: 0, anchor_server_time_ms: 1, updated_by: null }).status,
    ).toBe("paused");
  });

  it("describes the loaded item as a track of the room's source, or nothing", () => {
    expect(toSyncedState(playback(2), "youtube").track).toEqual({ providerId: "youtube", providerTrackId: "dQw4w9WgXcQ" });
    expect(toSyncedState(playback(2, { providerItemId: null, queueItemId: null }), "youtube").track).toBeNull();
  });
});
