/**
 * Adding songs from SONORA's music pages to a listening room's queue.
 *
 * Pure rules, safe in the browser and on the server: which of a member's rooms
 * can take a song, what a request must look like, and the sentence that tells
 * the member what happened. A room queue row keeps only the provider and the
 * song's id (docs/MUSIC_SOURCES.md), so that is all that is ever sent.
 *
 * Why a room can refuse a song: every room has ONE music source for life. A
 * Spotify room only plays Spotify songs (each member on their own account, never
 * in sync) and a YouTube room only YouTube videos, so a song from the other
 * provider is not offered a button that cannot work.
 */
import { z } from "zod";

import { isValidTrackRef, LIBRARY_PROVIDERS, trackKey, type LibraryProvider, type TrackRef } from "@/lib/library/track-ref";
import { getSourceCapabilities, type MusicSourceId } from "@/lib/music/sources/capabilities";
import { uuidSchema } from "@/lib/validation/common";
import type { RoomRole } from "@/types/rooms";

/** Songs one request may add (an album page adds its first 50). */
export const MAX_SONGS_PER_ROOM_ADD = 50;
/** The most a room's queue holds. The database enforces it (migration 2). */
export const ROOM_QUEUE_LIMIT = 100;
/** Rooms listed in the picker (a member is rarely in more). */
export const MAX_ROOMS_LISTED = 50;

/** A room as the picker shows it. */
export interface RoomChoice {
  readonly id: string;
  readonly name: string;
  readonly source: MusicSourceId;
  readonly isPrivate: boolean;
  readonly role: RoomRole | null;
}

export type RoomFit = { readonly ok: true } | { readonly ok: false; readonly reason: string };

/** Whether a room with this music source can take songs from this provider. */
export function roomFit(source: MusicSourceId, provider: LibraryProvider): RoomFit {
  const room = getSourceCapabilities(source);
  const song = getSourceCapabilities(provider);
  if (room.availability === "coming_soon") {
    return { ok: false, reason: `${room.label} rooms are coming soon and cannot take songs yet.` };
  }
  if (source !== provider) {
    return { ok: false, reason: `This room plays ${room.label}, so it cannot take ${song.label} songs. Each room uses one music source.` };
  }
  return { ok: true };
}

export interface SplitRooms {
  readonly usable: readonly RoomChoice[];
  readonly blocked: readonly { readonly room: RoomChoice; readonly reason: string }[];
}

/** The rooms that can take songs from a provider, and the others with the reason. Order is kept. */
export function splitRooms(rooms: readonly RoomChoice[], provider: LibraryProvider): SplitRooms {
  const usable: RoomChoice[] = [];
  const blocked: { room: RoomChoice; reason: string }[] = [];
  for (const room of rooms) {
    const fit = roomFit(room.source, provider);
    if (fit.ok) usable.push(room);
    else blocked.push({ room, reason: fit.reason });
  }
  return { usable, blocked };
}

/** The strict shape of "add these songs to this room". Extra fields are refused. */
export const addSongsToRoomSchema = z
  .object({
    roomId: uuidSchema,
    refs: z
      .array(z.object({ provider: z.enum(LIBRARY_PROVIDERS), providerId: z.string().max(40) }).strict())
      .min(1, "Choose at least one song.")
      .max(MAX_SONGS_PER_ROOM_ADD, `Add at most ${MAX_SONGS_PER_ROOM_ADD} songs at a time.`),
  })
  .strict();

export type SongCheck =
  | { readonly ok: true; readonly provider: LibraryProvider; readonly ids: readonly string[] }
  | { readonly ok: false; readonly message: string };

/**
 * One provider, every id the right shape, repeats dropped (order kept). A request
 * that mixes providers is refused because a room can only take one.
 */
export function checkSongRefs(refs: readonly { provider: unknown; providerId: unknown }[]): SongCheck {
  const first = refs[0];
  if (!first || !isValidTrackRef(first)) return { ok: false, message: "That is not a valid song." };
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const ref of refs) {
    if (!isValidTrackRef(ref)) return { ok: false, message: "That is not a valid song." };
    if (ref.provider !== first.provider) {
      return { ok: false, message: "A room takes songs from one music source, so Spotify and YouTube songs cannot be added together." };
    }
    const key = trackKey(ref);
    if (seen.has(key)) continue;
    seen.add(key);
    ids.push(ref.providerId);
  }
  return { ok: true, provider: first.provider, ids };
}

/** What happened when songs were added to one room. */
export interface AddSongsResult {
  /** Songs put on the queue. */
  readonly added: number;
  /** Songs that were already on the queue, so were left alone. */
  readonly alreadyThere: number;
  /** Songs not tried or refused after the first problem. */
  readonly notAdded: number;
  /** Why the run stopped early: the queue is full, or something else went wrong. */
  readonly stoppedBy: "queue_full" | "error" | null;
}

const songs = (count: number) => `${count} ${count === 1 ? "song" : "songs"}`;

/** One plain sentence about the outcome, for the dialog and the toast. */
export function describeAdded(roomName: string, result: AddSongsResult): string {
  const parts: string[] = [];
  if (result.added > 0) parts.push(result.added === 1 ? `Added to ${roomName}.` : `Added ${songs(result.added)} to ${roomName}.`);
  if (result.alreadyThere > 0) {
    parts.push(
      result.added === 0 && result.alreadyThere === 1
        ? `That song is already in ${roomName}'s queue.`
        : `${songs(result.alreadyThere)} ${result.alreadyThere === 1 ? "was" : "were"} already in the queue.`,
    );
  }
  if (result.notAdded > 0) {
    parts.push(
      result.stoppedBy === "queue_full"
        ? `The queue is full (${ROOM_QUEUE_LIMIT} songs), so ${songs(result.notAdded)} could not be added.`
        : `${songs(result.notAdded)} could not be added. Try again in a moment.`,
    );
  }
  return parts.join(" ") || `Nothing was added to ${roomName}.`;
}

/** The rooms of a list that already hold a song, from the (room, song id) pairs the database returned. */
export function roomsHolding(pairs: readonly { room_id: string; provider_item_id: string }[], providerId: string): string[] {
  return [...new Set(pairs.filter((pair) => pair.provider_item_id === providerId).map((pair) => pair.room_id))];
}

export type { TrackRef };
