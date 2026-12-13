/**
 * Browser-side preparation of a room cover picture. Runs only in the browser.
 *
 * The chosen picture is cropped to a centred 16:9 frame, shrunk to 1280 x 720 and
 * re-saved. That keeps uploads small and, because the picture is redrawn from its
 * pixels, camera metadata (such as where it was taken) is left behind. The server
 * still checks the result: this is a courtesy, not a security boundary.
 */
import { AVATAR_INPUT_MAX_BYTES, AvatarImageError, checkAvatarInput } from "@/lib/profiles/image-client";

import { COVER_MAX_BYTES } from "./cover";

export { AVATAR_ACCEPT as COVER_ACCEPT, AVATAR_INPUT_MAX_BYTES as COVER_INPUT_MAX_BYTES } from "@/lib/profiles/image-client";
export { AvatarImageError as CoverImageError };

const WIDTH = 1280;
const HEIGHT = 720;

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> =>
  new Promise((resolve) => canvas.toBlob(resolve, type, quality));

export async function prepareCoverBlob(file: File): Promise<Blob> {
  checkAvatarInput(file);
  if (file.size > AVATAR_INPUT_MAX_BYTES) throw new AvatarImageError("That picture is too large. Choose one under 12 MB.");

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new AvatarImageError("That file could not be read as a picture.");
  }

  // The largest 16:9 frame that fits inside the picture, centred.
  const frameWidth = Math.min(bitmap.width, (bitmap.height * WIDTH) / HEIGHT);
  const frameHeight = (frameWidth * HEIGHT) / WIDTH;
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new AvatarImageError("Your browser could not prepare the picture.");
  }
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, (bitmap.width - frameWidth) / 2, (bitmap.height - frameHeight) / 2, frameWidth, frameHeight, 0, 0, WIDTH, HEIGHT);
  bitmap.close();

  let blob = await toBlob(canvas, "image/webp", 0.85);
  if (!blob || blob.type !== "image/webp") blob = await toBlob(canvas, "image/jpeg", 0.88);
  if (!blob) throw new AvatarImageError("Your browser could not prepare the picture.");
  if (blob.size > COVER_MAX_BYTES) throw new AvatarImageError("The prepared picture is still over 2 MB. Try a simpler image.");
  return blob;
}
