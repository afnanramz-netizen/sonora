/**
 * Profile cover pictures. The same file checks as profile pictures (the first bytes
 * of the file decide what it is, not its name); the folder rule is the same too: a
 * cover lives in the OWNER's folder, "<user id>/<random id>.<ext>".
 */
export { AVATAR_MAX_BYTES as PROFILE_COVER_MAX_BYTES, detectAvatarImageType as detectProfileCoverType } from "@/lib/profiles/image";

export const PROFILE_COVER_BUCKET = "profile-covers";

export function profileCoverObjectPath(userId: string, randomId: string, ext: "jpg" | "png" | "webp"): string {
  return `${userId}/${randomId}.${ext}`;
}

/** True only for a path inside this person's own folder, in the exact shape the database accepts. */
export function isOwnProfileCoverPath(userId: string, path: string): boolean {
  const escaped = userId.replace(/[^0-9a-f-]/gi, "");
  return new RegExp(`^${escaped}/[0-9a-f-]{36}\\.(jpg|png|webp)$`).test(path);
}

/** The public address of a cover (the bucket is public; file names are random and unguessable). */
export function profileCoverPublicUrl(supabaseUrl: string, path: string | null): string | null {
  if (!path) return null;
  const base = supabaseUrl.replace(/\/+$/, "");
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  return `${base}/storage/v1/object/public/${PROFILE_COVER_BUCKET}/${encoded}`;
}
