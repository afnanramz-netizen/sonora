/**
 * Invite links. A room's invite is a 32-character code (122 bits of randomness,
 * so it cannot be guessed), shared as a link to /rooms/join/<code>. People may
 * paste either the whole link or just the code.
 */
const CODE = /^[0-9a-f]{32}$/;

export function parseInviteCode(raw: string): string | null {
  const text = raw.trim().toLowerCase();
  if (CODE.test(text)) return text;

  let path: string;
  try {
    path = new URL(text.includes("://") ? text : `https://${text}`).pathname;
  } catch {
    return null;
  }
  const match = /\/rooms\/join\/([0-9a-f]{32})\/?$/.exec(path);
  return match?.[1] ?? null;
}

export function invitePath(code: string): string {
  return `/rooms/join/${code}`;
}

export const ROOM_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Real rooms have a UUID in their address; the sample rooms use short names. */
export function isLiveRoomId(value: string): boolean {
  return ROOM_ID_PATTERN.test(value);
}
