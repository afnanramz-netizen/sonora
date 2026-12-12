import { describe, expect, it } from "vitest";

import { artists } from "@/lib/mock-data/artists";
import { friendInvitations, friends } from "@/lib/mock-data/friends";
import { getArtist, getTrack, getUser } from "@/lib/mock-data/lookup";
import { openingMessages, reactionEmojis } from "@/lib/mock-data/messages";
import { notifications, profileActivity, recentActivity } from "@/lib/mock-data/notifications";
import { participantsForRoom } from "@/lib/mock-data/participants";
import { albums, collections, genres, playlists } from "@/lib/mock-data/playlists";
import { YOUR_ROOM_ID, roomIds, rooms } from "@/lib/mock-data/rooms";
import { tracks } from "@/lib/mock-data/tracks";
import { ME_ID, demoUsers, myProfile } from "@/lib/mock-data/users";
import { YOUR_ROOM_STORAGE_KEY, defaultYourRoom, isYourRoomDraft } from "@/lib/mock-data/your-room";
import { ROOM_CATEGORIES } from "@/types/content";

const unique = (values: readonly string[]) => new Set(values).size === values.length;

describe("demo content is consistent", () => {
  it("has unique ids in every list", () => {
    expect(unique(demoUsers.map((u) => u.id))).toBe(true);
    expect(unique(demoUsers.map((u) => u.username))).toBe(true);
    expect(unique(artists.map((a) => a.id))).toBe(true);
    expect(unique(tracks.map((t) => t.id))).toBe(true);
    expect(unique(playlists.map((p) => p.id))).toBe(true);
    expect(unique(albums.map((a) => a.id))).toBe(true);
    expect(unique(rooms.map((r) => r.id))).toBe(true);
    expect(unique(notifications.map((n) => n.id))).toBe(true);
    expect(unique(openingMessages.map((m) => m.id))).toBe(true);
  });

  it("only refers to things that exist", () => {
    for (const track of tracks) expect(getArtist(track.artistId), `artist of ${track.id}`).toBeDefined();
    for (const room of rooms) {
      expect(getUser(room.hostId), `host of ${room.id}`).toBeDefined();
      expect(getTrack(room.trackId), `track of ${room.id}`).toBeDefined();
      for (const id of room.participantIds) expect(getUser(id), `participant ${id} of ${room.id}`).toBeDefined();
      expect(room.participantIds, `host is listed in ${room.id}`).toContain(room.hostId);
      expect(ROOM_CATEGORIES).toContain(room.category);
    }
    for (const playlist of playlists) {
      expect(getUser(playlist.ownerId)).toBeDefined();
      for (const id of playlist.trackIds) expect(getTrack(id), `track ${id} in ${playlist.id}`).toBeDefined();
    }
    for (const album of albums) expect(getArtist(album.artistId)).toBeDefined();
    for (const friend of friends) {
      if (friend.roomId) expect(rooms.some((r) => r.id === friend.roomId)).toBe(true);
      if (friend.trackId) expect(getTrack(friend.trackId)).toBeDefined();
    }
    for (const item of [...friendInvitations, ...recentActivity, ...profileActivity]) {
      expect(getUser("userId" in item ? item.userId : item.id)).toBeDefined();
    }
  });

  it("exposes every room (and your sample room) to the room route", () => {
    expect(roomIds).toContain(YOUR_ROOM_ID);
    for (const room of rooms) expect(roomIds).toContain(room.id);
  });

  it("builds a participant list per room with exactly one host", () => {
    for (const room of rooms) {
      const people = participantsForRoom(room);
      expect(people).toHaveLength(room.participantIds.length);
      expect(people.filter((p) => p.role === "host")).toHaveLength(1);
      expect(people.find((p) => p.userId === ME_ID)?.muted ?? false).toBe(false);
    }
  });

  it("friends are people who exist and none of them is you", () => {
    expect(friends.every((f) => f.id !== ME_ID && getUser(f.id))).toBe(true);
    expect(myProfile.friendsCount).toBe(friends.length);
  });

  it("uses no web addresses, so no outside images or audio can be loaded", () => {
    const everything = JSON.stringify({ demoUsers, friends, artists, tracks, playlists, albums, collections, genres, rooms, openingMessages, notifications });
    expect(everything).not.toMatch(/https?:\/\//i);
    expect(everything).not.toMatch(/\.(mp3|wav|ogg|flac|m4a|jpe?g|png|webp)\b/i);
  });

  it("makes no claims of real people or verified accounts", () => {
    expect(myProfile.verified).toBe(false);
    for (const user of demoUsers) expect(user.username).toMatch(/^[a-z0-9_]{3,24}$/);
  });

  it("has sensible values", () => {
    for (const track of tracks) {
      expect(track.durationSec).toBeGreaterThan(60);
      expect(track.plays).toBeGreaterThan(0);
    }
    for (const room of rooms) expect(room.listeners).toBeGreaterThanOrEqual(0);
    expect(reactionEmojis.length).toBeGreaterThanOrEqual(4);
    expect(genres.length).toBeGreaterThanOrEqual(5);
    expect(collections).toHaveLength(3);
  });
});

describe("your sample room draft", () => {
  it("accepts a valid draft and rejects bad ones", () => {
    expect(isYourRoomDraft(defaultYourRoom)).toBe(true);
    expect(isYourRoomDraft({ name: "Hi", category: "Chill", isPrivate: true })).toBe(true);
    expect(isYourRoomDraft({ name: "", category: "Chill", isPrivate: false })).toBe(false);
    expect(isYourRoomDraft({ name: "x".repeat(41), category: "Chill", isPrivate: false })).toBe(false);
    expect(isYourRoomDraft({ name: "Ok", category: "Opera", isPrivate: false })).toBe(false);
    expect(isYourRoomDraft({ name: "Ok", category: "Chill", isPrivate: "yes" })).toBe(false);
    expect(isYourRoomDraft(null)).toBe(false);
    expect(YOUR_ROOM_STORAGE_KEY).toBe("sonora-demo-room");
  });
});
