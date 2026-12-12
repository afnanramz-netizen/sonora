import type {
  ArtistSummary,
  PlaylistSummary,
  RoomSummary,
  TrackSummary,
  UserSummary,
} from "@/types/content";

import { artists } from "./artists";
import { playlists } from "./playlists";
import { rooms } from "./rooms";
import { tracks } from "./tracks";
import { demoUsers } from "./users";

/** Lookups over the demo modules. They return undefined for unknown ids. */

const userById = new Map(demoUsers.map((user) => [user.id, user]));
const artistById = new Map(artists.map((artist) => [artist.id, artist]));
const trackById = new Map(tracks.map((track) => [track.id, track]));
const roomById = new Map(rooms.map((room) => [room.id, room]));
const playlistById = new Map(playlists.map((playlist) => [playlist.id, playlist]));

export const getUser = (id: string): UserSummary | undefined => userById.get(id);
export const getArtist = (id: string): ArtistSummary | undefined => artistById.get(id);
export const getTrack = (id: string): TrackSummary | undefined => trackById.get(id);
export const getRoom = (id: string): RoomSummary | undefined => roomById.get(id);
export const getPlaylist = (id: string): PlaylistSummary | undefined => playlistById.get(id);

/** A track with its artist's name resolved, ready to draw. */
export interface TrackView extends TrackSummary {
  readonly artistName: string;
}

export function toTrackView(track: TrackSummary): TrackView {
  return { ...track, artistName: getArtist(track.artistId)?.name ?? "Unknown artist" };
}

export const trackViews: readonly TrackView[] = tracks.map(toTrackView);

export function getTrackView(id: string): TrackView | undefined {
  const track = trackById.get(id);
  return track ? toTrackView(track) : undefined;
}

/** Display name of a user, or a safe fallback. */
export function userName(id: string): string {
  return userById.get(id)?.name ?? "Someone";
}
