import { createHash, randomBytes } from "node:crypto";

/**
 * Making and hashing invitation-link tokens. Used by Server Actions only (it needs
 * Node's crypto, so a browser bundle could not even load it): the token is made here,
 * shown to the person who asked for it ONCE, and from then on only its SHA-256
 * hash exists anywhere (in the database). Nobody, including the database's
 * owner, can read a token back, and a leaked copy of the table opens no room.
 */
export function makeInviteToken(): string {
  return randomBytes(32).toString("base64url"); // 256 random bits, 43 characters
}

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
