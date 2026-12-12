/**
 * Naming rules for LiveKit rooms and participants.
 *
 * LiveKit only ever sees opaque ids: never an email address, username or
 * display name (those can change and are personal data). Display names are
 * fetched from our own database by id when the interface needs them.
 */
import { uuidSchema } from "@/lib/validation/common";

const ROOM_NAME_PREFIX = "sonora-room-";

/** LiveKit room name for a SONORA room id. One-to-one and reversible. */
export function livekitRoomName(roomId: string): string {
  return `${ROOM_NAME_PREFIX}${uuidSchema.parse(roomId).toLowerCase()}`;
}

/** Reverses livekitRoomName(). Returns null for names SONORA did not create. */
export function parseLivekitRoomName(name: string): string | null {
  if (!name.startsWith(ROOM_NAME_PREFIX)) return null;
  const parsed = uuidSchema.safeParse(name.slice(ROOM_NAME_PREFIX.length));
  return parsed.success ? parsed.data.toLowerCase() : null;
}

/** A participant's identity is their SONORA user id and nothing else. */
export function participantIdentity(userId: string): string {
  return uuidSchema.parse(userId).toLowerCase();
}
