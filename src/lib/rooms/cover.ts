/**
 * Room cover pictures. Same file checks as profile pictures (the first bytes of
 * the file decide what it is, not its name); a different folder rule: a cover
 * lives in the ROOM's folder, "<room id>/<random id>.<ext>", and only the host
 * may write there (enforced by Storage's Row Level Security as well).
 */
export { AVATAR_MAX_BYTES as COVER_MAX_BYTES, detectAvatarImageType as detectCoverImageType } from "@/lib/profiles/image";

export const COVER_BUCKET = "room-covers";

export function coverObjectPath(roomId: string, randomId: string, ext: "jpg" | "png" | "webp"): string {
  return `${roomId}/${randomId}.${ext}`;
}

/** True only for a path inside this room's own folder, in the exact shape the database accepts. */
export function isRoomCoverPath(roomId: string, path: string): boolean {
  const escaped = roomId.replace(/[^0-9a-f-]/gi, "");
  return new RegExp(`^${escaped}/[0-9a-f-]{36}\\.(jpg|png|webp)$`).test(path);
}

/** The public address of a cover (the bucket is public; file names are random and unguessable). */
export function coverPublicUrl(supabaseUrl: string, path: string | null): string | null {
  if (!path) return null;
  const base = supabaseUrl.replace(/\/+$/, "");
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  return `${base}/storage/v1/object/public/${COVER_BUCKET}/${encoded}`;
}
