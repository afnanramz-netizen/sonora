/**
 * Reading an invitation the way people share it: a link, or just the code.
 * No secrets are made here (see invite-secret.ts, which only the server uses).
 *
 * Two kinds exist:
 *  - a link token: 43 characters of letters, digits, "-" and "_" (256 random
 *    bits). Capital letters matter. The database keeps only its SHA-256 hash.
 *  - an old permanent code: 32 lower-case hex characters, from before links.
 */
const LINK_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const LEGACY_CODE = /^[0-9a-f]{32}$/i;
const JOIN_PATH = /\/rooms\/join\/([A-Za-z0-9_-]{43}|[0-9a-fA-F]{32})\/?$/;

export type ParsedInvite =
  | { readonly kind: "link"; readonly token: string }
  | { readonly kind: "legacy"; readonly code: string };

function classify(text: string): ParsedInvite | null {
  if (LEGACY_CODE.test(text)) return { kind: "legacy", code: text.toLowerCase() };
  if (LINK_TOKEN.test(text)) return { kind: "link", token: text };
  return null;
}

/** Accepts a whole invitation link or only the code or token. Returns null for anything else. */
export function parseInvite(raw: string): ParsedInvite | null {
  const text = raw.trim();
  if (text.length === 0 || text.length > 300) return null;

  const direct = classify(text);
  if (direct) return direct;

  let path: string;
  try {
    path = new URL(text.includes("://") ? text : `https://${text}`).pathname;
  } catch {
    return null;
  }
  const match = JOIN_PATH.exec(path);
  return match?.[1] ? classify(match[1]) : null;
}

export function joinPath(secret: string): string {
  return `/rooms/join/${secret}`;
}
