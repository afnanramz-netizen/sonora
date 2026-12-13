import { describe, expect, it } from "vitest";

import {
  MAX_SONGS_PER_ROOM_ADD,
  ROOM_QUEUE_LIMIT,
  addSongsToRoomSchema,
  checkSongRefs,
  describeAdded,
  roomFit,
  roomsHolding,
  splitRooms,
  type AddSongsResult,
  type RoomChoice,
} from "@/lib/rooms/add-songs";

const ROOM = "11111111-2222-4333-8444-555555555555";
const SP = "4uLU6hMCjMI75M1A2tKUQC";
const SP2 = "0VjIjW4GlUZAMYd2vXMi3b";
const YT = "dQw4w9WgXcQ";

const room = (over: Partial<RoomChoice> & { id: string }): RoomChoice => ({
  name: "A room",
  source: "spotify",
  isPrivate: false,
  role: "member",
  ...over,
});

describe("which rooms can take a song", () => {
  it("accepts a song from the room's own source", () => {
    expect(roomFit("spotify", "spotify")).toEqual({ ok: true });
    expect(roomFit("youtube", "youtube")).toEqual({ ok: true });
  });

  it("refuses a song from the other provider, saying why in plain words", () => {
    const spotifyInYoutube = roomFit("youtube", "spotify");
    expect(spotifyInYoutube.ok).toBe(false);
    if (!spotifyInYoutube.ok) expect(spotifyInYoutube.reason).toMatch(/plays YouTube.*cannot take Spotify songs/);
    const youtubeInSpotify = roomFit("spotify", "youtube");
    expect(youtubeInSpotify.ok).toBe(false);
    if (!youtubeInSpotify.ok) expect(youtubeInSpotify.reason).toMatch(/plays Spotify.*cannot take YouTube songs/);
  });

  it("refuses everything for a SONORA Music room (coming soon)", () => {
    for (const provider of ["spotify", "youtube"] as const) {
      const fit = roomFit("sonora", provider);
      expect(fit.ok).toBe(false);
      if (!fit.ok) expect(fit.reason).toMatch(/coming soon/);
    }
  });

  it("splits a member's rooms into usable and blocked, keeping their order", () => {
    const rooms = [
      room({ id: "a", source: "youtube", isPrivate: true }),
      room({ id: "b", source: "spotify" }),
      room({ id: "c", source: "sonora" }),
      room({ id: "d", source: "spotify" }),
    ];
    const spotify = splitRooms(rooms, "spotify");
    expect(spotify.usable.map((r) => r.id)).toEqual(["b", "d"]);
    expect(spotify.blocked.map((entry) => entry.room.id)).toEqual(["a", "c"]);
    expect(spotify.blocked.every((entry) => entry.reason.length > 0)).toBe(true);
    const youtube = splitRooms(rooms, "youtube");
    expect(youtube.usable.map((r) => r.id)).toEqual(["a"]);
    expect(youtube.blocked.map((entry) => entry.room.id)).toEqual(["b", "c", "d"]);
  });

  it("handles a member in no rooms", () => {
    expect(splitRooms([], "spotify")).toEqual({ usable: [], blocked: [] });
  });
});

describe("the add-songs request", () => {
  it("accepts one song or several, with a room id", () => {
    expect(addSongsToRoomSchema.safeParse({ roomId: ROOM, refs: [{ provider: "spotify", providerId: SP }] }).success).toBe(true);
    const many = Array.from({ length: MAX_SONGS_PER_ROOM_ADD }, () => ({ provider: "spotify", providerId: SP }));
    expect(addSongsToRoomSchema.safeParse({ roomId: ROOM, refs: many }).success).toBe(true);
  });

  it("refuses an empty list, too many songs, a bad room id and a SONORA or unknown provider", () => {
    expect(addSongsToRoomSchema.safeParse({ roomId: ROOM, refs: [] }).success).toBe(false);
    const tooMany = Array.from({ length: MAX_SONGS_PER_ROOM_ADD + 1 }, () => ({ provider: "spotify", providerId: SP }));
    expect(addSongsToRoomSchema.safeParse({ roomId: ROOM, refs: tooMany }).success).toBe(false);
    expect(addSongsToRoomSchema.safeParse({ roomId: "not-a-uuid", refs: [{ provider: "spotify", providerId: SP }] }).success).toBe(false);
    expect(addSongsToRoomSchema.safeParse({ roomId: ROOM, refs: [{ provider: "sonora", providerId: SP }] }).success).toBe(false);
    expect(addSongsToRoomSchema.safeParse({ roomId: ROOM, refs: [{ provider: "apple", providerId: SP }] }).success).toBe(false);
  });

  it("refuses extra fields anywhere (no label, no added-by, nothing smuggled in)", () => {
    expect(addSongsToRoomSchema.safeParse({ roomId: ROOM, refs: [{ provider: "spotify", providerId: SP }], label: "x" }).success).toBe(false);
    expect(addSongsToRoomSchema.safeParse({ roomId: ROOM, refs: [{ provider: "youtube", providerId: YT, label: "x" }] }).success).toBe(false);
    expect(addSongsToRoomSchema.safeParse({ roomId: ROOM, refs: [{ provider: "youtube", providerId: YT, addedBy: ROOM }] }).success).toBe(false);
  });
});

describe("checking the songs", () => {
  it("returns the provider and the ids in order, dropping repeats", () => {
    const checked = checkSongRefs([
      { provider: "spotify", providerId: SP },
      { provider: "spotify", providerId: SP2 },
      { provider: "spotify", providerId: SP },
    ]);
    expect(checked).toEqual({ ok: true, provider: "spotify", ids: [SP, SP2] });
  });

  it("refuses mixed providers because a room has one source", () => {
    const checked = checkSongRefs([
      { provider: "spotify", providerId: SP },
      { provider: "youtube", providerId: YT },
    ]);
    expect(checked.ok).toBe(false);
  });

  it("refuses ids of the wrong shape, including anything that could change an address", () => {
    for (const providerId of ["", "short", "../me", `${SP}x`, "4uLU6hMCjMI75M1A2tKU!", `${YT}?x=1`]) {
      expect(checkSongRefs([{ provider: "spotify", providerId }]).ok).toBe(false);
    }
    expect(checkSongRefs([{ provider: "youtube", providerId: SP }]).ok).toBe(false);
    expect(checkSongRefs([{ provider: "youtube", providerId: "dQw4w9WgXc" }]).ok).toBe(false);
    expect(checkSongRefs([{ provider: "nope", providerId: SP }]).ok).toBe(false);
    expect(checkSongRefs([]).ok).toBe(false);
  });

  it("refuses a list whose later song is invalid, even if the first is fine", () => {
    expect(checkSongRefs([{ provider: "spotify", providerId: SP }, { provider: "spotify", providerId: "bad" }]).ok).toBe(false);
  });
});

describe("saying what happened", () => {
  const base: AddSongsResult = { added: 0, alreadyThere: 0, notAdded: 0, stoppedBy: null };

  it("names the room for one song added", () => {
    expect(describeAdded("Late night", { ...base, added: 1 })).toBe("Added to Late night.");
  });

  it("counts several songs", () => {
    expect(describeAdded("Late night", { ...base, added: 12 })).toBe("Added 12 songs to Late night.");
  });

  it("says when the one song was already there", () => {
    expect(describeAdded("Late night", { ...base, alreadyThere: 1 })).toBe("That song is already in Late night's queue.");
  });

  it("mixes added and already-there for an album", () => {
    expect(describeAdded("Late night", { ...base, added: 10, alreadyThere: 2 })).toBe("Added 10 songs to Late night. 2 songs were already in the queue.");
    expect(describeAdded("Late night", { ...base, added: 1, alreadyThere: 1 })).toBe("Added to Late night. 1 song was already in the queue.");
  });

  it("says plainly when the queue filled up part-way", () => {
    const sentence = describeAdded("Late night", { added: 7, alreadyThere: 0, notAdded: 5, stoppedBy: "queue_full" });
    expect(sentence).toContain("Added 7 songs to Late night.");
    expect(sentence).toContain(`The queue is full (${ROOM_QUEUE_LIMIT} songs), so 5 songs could not be added.`);
  });

  it("says plainly when another problem stopped the run, without technical words", () => {
    const sentence = describeAdded("Late night", { added: 2, alreadyThere: 0, notAdded: 1, stoppedBy: "error" });
    expect(sentence).toContain("1 song could not be added. Try again in a moment.");
  });

  it("never returns an empty sentence", () => {
    expect(describeAdded("Late night", base)).toBe("Nothing was added to Late night.");
  });
});

describe("which rooms already hold a song", () => {
  it("lists each room once, only for the asked song", () => {
    const pairs = [
      { room_id: "r1", provider_item_id: SP },
      { room_id: "r1", provider_item_id: SP },
      { room_id: "r2", provider_item_id: SP2 },
      { room_id: "r3", provider_item_id: SP },
    ];
    expect(roomsHolding(pairs, SP)).toEqual(["r1", "r3"]);
    expect(roomsHolding(pairs, "none")).toEqual([]);
  });
});
