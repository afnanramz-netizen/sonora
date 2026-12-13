/**
 * Checks for profile pictures. A file's NAME and the type the browser CLAIMS can
 * both be faked, so the server looks at the first bytes of the file itself (its
 * "magic bytes") to see what it really is. Pure functions: easy to unit test.
 */
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024; // 2 MB, matches the storage bucket limit

export type AvatarImageType = { mime: "image/jpeg" | "image/png" | "image/webp"; ext: "jpg" | "png" | "webp" };

/** Returns what the bytes really are, or null if it is not a JPEG, PNG or WebP. */
export function detectAvatarImageType(bytes: Uint8Array): AvatarImageType | null {
  // JPEG: FF D8 FF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mime: "image/png", ext: "png" };
  }
  // WebP: "RIFF" .... "WEBP"
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mime: "image/webp", ext: "webp" };
  }
  return null;
}

/** The storage path for a new picture: "<user id>/<random id>.<ext>". */
export function avatarObjectPath(userId: string, randomId: string, ext: AvatarImageType["ext"]): string {
  return `${userId}/${randomId}.${ext}`;
}

/** True only for a path inside the user's own folder, in the exact shape the database accepts. */
export function isOwnAvatarPath(userId: string, path: string): boolean {
  const escaped = userId.replace(/[^0-9a-f-]/gi, "");
  return new RegExp(`^${escaped}/[0-9a-f-]{36}\\.(jpg|png|webp)$`).test(path);
}
