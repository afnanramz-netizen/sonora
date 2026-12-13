/**
 * Browser-side preparation of a profile picture. Runs only in the browser.
 *
 * The chosen photo is cropped to a centred square, shrunk to 512 x 512 and
 * re-saved. That keeps uploads small and fast, and, because the picture is
 * redrawn from its pixels, camera metadata such as the location it was taken
 * at is left behind. (The server still checks the result: this is a courtesy,
 * not a security boundary.)
 */
import { AVATAR_MAX_BYTES } from "./image";

export const AVATAR_INPUT_MAX_BYTES = 12 * 1024 * 1024; // the original may be a large photo
export const AVATAR_ACCEPT = "image/jpeg,image/png,image/webp";
const OUTPUT_SIZE = 512;

export class AvatarImageError extends Error {}

export function checkAvatarInput(file: File): void {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new AvatarImageError("Use a JPEG, PNG or WebP picture.");
  }
  if (file.size > AVATAR_INPUT_MAX_BYTES) {
    throw new AvatarImageError("That picture is too large. Choose one under 12 MB.");
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

export async function prepareAvatarBlob(file: File): Promise<Blob> {
  checkAvatarInput(file);

  let bitmap: ImageBitmap;
  try {
    // "from-image" applies the photo's rotation, so portraits are not sideways.
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new AvatarImageError("That file could not be read as a picture.");
  }

  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = OUTPUT_SIZE;
  canvas.height = OUTPUT_SIZE;
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new AvatarImageError("Your browser could not prepare the picture.");
  }
  context.imageSmoothingQuality = "high";
  context.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    OUTPUT_SIZE,
    OUTPUT_SIZE,
  );
  bitmap.close();

  // Prefer WebP (small); fall back to JPEG where the browser cannot write it.
  let blob = await toBlob(canvas, "image/webp", 0.88);
  if (!blob || blob.type !== "image/webp") blob = await toBlob(canvas, "image/jpeg", 0.9);
  if (!blob) throw new AvatarImageError("Your browser could not prepare the picture.");
  if (blob.size > AVATAR_MAX_BYTES) {
    throw new AvatarImageError("The prepared picture is still over 2 MB. Try a simpler image.");
  }
  return blob;
}
