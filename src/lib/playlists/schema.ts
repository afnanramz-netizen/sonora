/**
 * The rules for playlists, in one place, safe in the browser and on the server:
 * limits, the three visibilities, the shapes of the data that travels to and
 * from the browser, and the checks on everything a member can send. The database
 * checks the same limits again (supabase/migrations/20261213210000_playlists.sql).
 *
 * A playlist remembers each song as provider + the provider's id, and nothing
 * else about it: titles, artists and covers are read live (docs/MUSIC_DISCOVERY.md).
 */
import { z } from "zod";

import { LIBRARY_PROVIDERS, MAX_REFS_PER_REQUEST, trackRefSchema, type LibraryProvider } from "@/lib/library/track-ref";

/** Match the database (migration 4). */
export const MAX_PLAYLISTS = 100;
export const MAX_PLAYLIST_TRACKS = 1000;
export const PLAYLIST_NAME_MAX = 60;
export const PLAYLIST_DESCRIPTION_MAX = 280;
/** One page of a playlist; also keeps Spotify lists within its 20-items-per-set guideline. */
export const PLAYLIST_PAGE_SIZE = 20;

export const PLAYLIST_VISIBILITIES = ["private", "unlisted", "public"] as const;
export type PlaylistVisibility = (typeof PLAYLIST_VISIBILITIES)[number];
/** The two a member can pick when sharing Liked Songs (a private copy would share nothing). */
export const SHAREABLE_VISIBILITIES = ["unlisted", "public"] as const;

export const VISIBILITY_LABEL: Readonly<Record<PlaylistVisibility, string>> = {
  private: "Private",
  unlisted: "Link only",
  public: "Public",
};

export const VISIBILITY_HELP: Readonly<Record<PlaylistVisibility, string>> = {
  private: "Only you can see it.",
  unlisted: "Not listed anywhere. Any signed-in SONORA member with the link can open it.",
  public: "Any signed-in SONORA member can open it.",
};

export function isPlaylistVisibility(value: unknown): value is PlaylistVisibility {
  return typeof value === "string" && (PLAYLIST_VISIBILITIES as readonly string[]).includes(value);
}

const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Playlist and playlist-song ids are random UUIDs. Anything else never reaches the database. */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_SHAPE.test(value);
}

// --- What travels to the browser -------------------------------------------

export interface PlaylistSummary {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly visibility: PlaylistVisibility;
  readonly trackCount: number;
  /** ISO 8601. */
  readonly updatedAt: string;
}

export interface PlaylistDetail extends PlaylistSummary {
  /** Shown only when the playlist is shared, never for a private one. */
  readonly ownerName: string | null;
  readonly isOwner: boolean;
  readonly createdAt: string;
}

export interface PlaylistTrackEntry {
  /** The id of this place in the playlist (not the provider's id). Used to move and remove. */
  readonly trackId: string;
  readonly provider: LibraryProvider;
  readonly providerId: string;
  readonly position: number;
  /** When it was added. ISO 8601. */
  readonly at: string;
}

// --- What a member can send ------------------------------------------------

/** One line: spaces tidied, no hidden characters. */
function oneLine(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

const HIDDEN_CHARACTERS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

export const playlistNameSchema = z
  .string()
  .transform(oneLine)
  .pipe(
    z
      .string()
      .min(1, "Give the playlist a name.")
      .max(PLAYLIST_NAME_MAX, `Keep the name to ${PLAYLIST_NAME_MAX} characters or fewer.`)
      .refine((value) => !HIDDEN_CHARACTERS.test(value), "That name has characters SONORA cannot save."),
  );

/** Empty means "no description". */
export const playlistDescriptionSchema = z
  .string()
  .transform(oneLine)
  .pipe(
    z
      .string()
      .max(PLAYLIST_DESCRIPTION_MAX, `Keep the description to ${PLAYLIST_DESCRIPTION_MAX} characters or fewer.`)
      .refine((value) => !HIDDEN_CHARACTERS.test(value), "That description has characters SONORA cannot save."),
  )
  .transform((value) => (value === "" ? null : value))
  .nullable()
  .optional()
  .transform((value) => value ?? null);

export const playlistVisibilitySchema = z.enum(PLAYLIST_VISIBILITIES);

const playlistIdSchema = z
  .string()
  .transform((value) => value.toLowerCase())
  .refine(isUuid, "That is not a valid playlist.");
const trackIdSchema = z
  .string()
  .transform((value) => value.toLowerCase())
  .refine(isUuid, "That is not a valid song in the playlist.");
const providerSchema = z.enum(LIBRARY_PROVIDERS);

export const createPlaylistSchema = z
  .object({
    name: playlistNameSchema,
    description: playlistDescriptionSchema,
    visibility: playlistVisibilitySchema.default("private"),
  })
  .strict();

export const updatePlaylistSchema = z
  .object({
    playlistId: playlistIdSchema,
    name: playlistNameSchema,
    description: playlistDescriptionSchema,
    visibility: playlistVisibilitySchema,
  })
  .strict();

export const playlistRefSchema = z.object({ playlistId: playlistIdSchema }).strict();

export const addTracksSchema = z
  .object({ playlistId: playlistIdSchema, refs: z.array(trackRefSchema).min(1).max(MAX_REFS_PER_REQUEST) })
  .strict();

export const removeTrackSchema = z.object({ playlistId: playlistIdSchema, trackId: trackIdSchema }).strict();

export const moveTrackSchema = z.object({ playlistId: playlistIdSchema, trackId: trackIdSchema, targetId: trackIdSchema }).strict();

export const addLikedSchema = z
  .object({ playlistId: playlistIdSchema, provider: providerSchema.nullish().transform((value) => value ?? null) })
  .strict();

export const shareLikedSchema = z
  .object({
    name: playlistNameSchema,
    visibility: z.enum(SHAREABLE_VISIBILITIES),
    provider: providerSchema.nullish().transform((value) => value ?? null),
  })
  .strict();

/** "Copy of Road trip", cut to fit the name limit. */
export function copyName(name: string): string {
  const copy = oneLine(`Copy of ${name}`);
  return copy.length <= PLAYLIST_NAME_MAX ? copy : copy.slice(0, PLAYLIST_NAME_MAX).trim();
}
