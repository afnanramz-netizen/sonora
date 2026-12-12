import { describe, expect, it } from "vitest";

import {
  livekitRoomName,
  parseLivekitRoomName,
  participantIdentity,
} from "@/lib/livekit/identity";
import {
  buildLiveKitGrant,
  LIVEKIT_TOKEN_TTL_SECONDS,
  resolveMediaPermissions,
  type MediaPermissions,
  type RoomMediaPolicy,
} from "@/lib/livekit/permissions";
import { livekitTokenRequestSchema } from "@/lib/livekit/token-request";
import { ROOM_ROLES } from "@/types/rooms";

const ROOM_ID = "3f2b8c1e-6d4a-4b9e-8a57-2c1d9e0f7a12";
const USER_ID = "9a1c4d7e-2b3f-4c5d-8e6f-0a1b2c3d4e5f";

describe("room names and identities", () => {
  it("round-trips a room id", () => {
    const name = livekitRoomName(ROOM_ID);
    expect(name).toBe(`sonora-room-${ROOM_ID}`);
    expect(parseLivekitRoomName(name)).toBe(ROOM_ID);
  });

  it("normalises case", () => {
    expect(livekitRoomName(ROOM_ID.toUpperCase())).toBe(`sonora-room-${ROOM_ID}`);
  });

  it("refuses to name a room from something that is not a UUID", () => {
    expect(() => livekitRoomName("my room")).toThrow();
  });

  it("returns null for rooms SONORA did not create", () => {
    expect(parseLivekitRoomName("some-other-room")).toBeNull();
    expect(parseLivekitRoomName("sonora-room-not-a-uuid")).toBeNull();
  });

  it("uses the user id as identity and rejects anything else (such as an email)", () => {
    expect(participantIdentity(USER_ID.toUpperCase())).toBe(USER_ID);
    expect(() => participantIdentity("person@example.com")).toThrow();
  });
});

describe("resolveMediaPermissions", () => {
  const closed: RoomMediaPolicy = { membersCanShareScreen: false };
  const open: RoomMediaPolicy = { membersCanShareScreen: true };

  it("lets the host do everything, whatever restrictions are passed", () => {
    expect(
      resolveMediaPermissions("host", closed, { canSpeak: false, canShareScreen: false }),
    ).toEqual({ canSpeak: true, canShareScreen: true });
  });

  it("lets co-hosts speak and share by default", () => {
    expect(resolveMediaPermissions("co_host", closed)).toEqual({
      canSpeak: true,
      canShareScreen: true,
    });
  });

  it("lets members speak, and share only if the room allows it", () => {
    expect(resolveMediaPermissions("member", closed)).toEqual({
      canSpeak: true,
      canShareScreen: false,
    });
    expect(resolveMediaPermissions("member", open)).toEqual({
      canSpeak: true,
      canShareScreen: true,
    });
  });

  it("applies per-person restrictions (a muted member)", () => {
    expect(resolveMediaPermissions("member", open, { canSpeak: false })).toEqual({
      canSpeak: false,
      canShareScreen: true,
    });
    expect(resolveMediaPermissions("co_host", closed, { canShareScreen: false })).toEqual({
      canSpeak: true,
      canShareScreen: false,
    });
  });

  it("never lets a restriction object grant more than the role allows", () => {
    expect(
      resolveMediaPermissions("member", closed, { canShareScreen: true }).canShareScreen,
    ).toBe(false);
  });
});

describe("buildLiveKitGrant", () => {
  const room = livekitRoomName(ROOM_ID);
  const combinations: MediaPermissions[] = [
    { canSpeak: true, canShareScreen: true },
    { canSpeak: true, canShareScreen: false },
    { canSpeak: false, canShareScreen: true },
    { canSpeak: false, canShareScreen: false },
  ];

  it.each(combinations)("is safe for %o", (permissions) => {
    const grant = buildLiveKitGrant(room, permissions);

    // Scoped to exactly one room, listening allowed.
    expect(grant.roomJoin).toBe(true);
    expect(grant.room).toBe(room);
    expect(grant.canSubscribe).toBe(true);

    // Publishing is on only with an explicit, non-empty list of sources.
    expect(grant.canPublish).toBe(grant.canPublishSources.length > 0);

    // The list matches the permissions, and never includes the camera.
    expect(grant.canPublishSources.includes("microphone")).toBe(permissions.canSpeak);
    expect(grant.canPublishSources.includes("screen_share")).toBe(permissions.canShareScreen);
    expect(grant.canPublishSources.includes("screen_share_audio")).toBe(
      permissions.canShareScreen,
    );
    expect(grant.canPublishSources).not.toContain("camera");

    // Chat and playback state do not use LiveKit data messages.
    expect(grant.canPublishData).toBe(false);
  });

  it("never carries admin or room-management rights", () => {
    for (const role of ROOM_ROLES) {
      const grant = buildLiveKitGrant(
        room,
        resolveMediaPermissions(role, { membersCanShareScreen: true }),
      );
      const keys = Object.keys(grant);
      for (const forbidden of ["roomAdmin", "roomCreate", "roomList", "roomRecord", "hidden", "recorder", "ingressAdmin"]) {
        expect(keys).not.toContain(forbidden);
      }
    }
  });

  it("keeps access tokens short-lived", () => {
    expect(LIVEKIT_TOKEN_TTL_SECONDS).toBeGreaterThan(0);
    expect(LIVEKIT_TOKEN_TTL_SECONDS).toBeLessThanOrEqual(60 * 60);
  });
});

describe("livekitTokenRequestSchema", () => {
  it("accepts a room id and nothing else", () => {
    expect(livekitTokenRequestSchema.safeParse({ roomId: ROOM_ID }).success).toBe(true);
  });

  it("rejects an invalid room id", () => {
    expect(livekitTokenRequestSchema.safeParse({ roomId: "abc" }).success).toBe(false);
    expect(livekitTokenRequestSchema.safeParse({}).success).toBe(false);
  });

  it("rejects fields the client must never choose", () => {
    for (const extra of [{ role: "host" }, { identity: USER_ID }, { canPublish: true }]) {
      expect(
        livekitTokenRequestSchema.safeParse({ roomId: ROOM_ID, ...extra }).success,
      ).toBe(false);
    }
  });
});
