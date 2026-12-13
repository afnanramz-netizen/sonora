import type { Profile } from "@/types/profile";

/** The columns the app reads, in the order of ProfileRow. */
export const PROFILE_COLUMNS =
  "id, username, display_name, avatar_path, bio, favorite_genres, listening_interests, created_at";

/** A row of public.profiles exactly as the database returns it. */
export interface ProfileRow {
  id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
  bio: string | null;
  favorite_genres: string[] | null;
  listening_interests: string[] | null;
  created_at: string;
}

export const AVATAR_BUCKET = "avatars";

/**
 * Public address of a stored picture. The bucket is public by design, and the
 * file name contains a random id, so an address cannot be guessed.
 */
export function avatarPublicUrl(supabaseUrl: string, path: string | null): string | null {
  if (!path) return null;
  const base = supabaseUrl.replace(/\/+$/, "");
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  return `${base}/storage/v1/object/public/${AVATAR_BUCKET}/${encoded}`;
}

export function toProfile(row: ProfileRow, supabaseUrl: string): Profile {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: avatarPublicUrl(supabaseUrl, row.avatar_path),
    bio: row.bio ?? "",
    favoriteGenres: row.favorite_genres ?? [],
    listeningInterests: row.listening_interests ?? [],
    createdAt: row.created_at,
  };
}

/** The username given to an account that has no profile yet (matches the database fallback). */
export function fallbackUsername(userId: string): string {
  return `user_${userId.replace(/-/g, "").slice(0, 12)}`;
}

/**
 * The display name for an account with no profile row: the name typed at
 * sign-up if usable, otherwise "Listener". Mirrors the database trigger.
 */
export function fallbackDisplayName(metadataName: unknown): string {
  if (typeof metadataName !== "string") return "Listener";
  const cleaned = metadataName
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40)
    .trim();
  return cleaned || "Listener";
}

/** "Joined December 2026". */
export function formatMemberSince(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return "";
  return `Joined ${new Intl.DateTimeFormat("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date)}`;
}

/**
 * A stable colour (0 to 359) for the generated avatar, derived from the account
 * id so the same person always gets the same colour, on every device.
 */
export function hueFromId(id: string): number {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) >>> 0;
  }
  return hash % 360;
}
