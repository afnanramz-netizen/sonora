import { prepareCoverBlob } from "@/lib/rooms/cover-client";
import type { ApiBody } from "@/features/library/api-client";

/**
 * Sends a room's cover picture to the cover endpoint (host only; the server and
 * the database check that again). Returns the new public address, or a sentence
 * explaining what went wrong. The picture is prepared in the browser first.
 */
export async function uploadRoomCover(roomId: string, file: File): Promise<{ ok: true; coverUrl: string | null } | { ok: false; message: string }> {
  let blob: Blob;
  try {
    blob = await prepareCoverBlob(file);
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "That picture could not be prepared." };
  }
  const form = new FormData();
  form.set("file", blob, "cover");
  return send(roomId, { method: "POST", body: form });
}

export function removeRoomCover(roomId: string) {
  return send(roomId, { method: "DELETE" });
}

async function send(roomId: string, init: RequestInit): Promise<{ ok: true; coverUrl: string | null } | { ok: false; message: string }> {
  try {
    const response = await fetch(`/api/v1/rooms/${roomId}/cover`, { ...init, cache: "no-store" });
    const body = (await response.json()) as ApiBody<{ coverUrl: string | null }>;
    return body.ok ? { ok: true, coverUrl: body.data.coverUrl } : { ok: false, message: body.error.message };
  } catch {
    return { ok: false, message: "SONORA could not reach its server. Check your connection and try again." };
  }
}
