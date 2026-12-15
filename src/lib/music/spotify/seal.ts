/**
 * Authenticated encryption for the Spotify connection cookie (AES-256-GCM).
 *
 * The cookie holds the member's Spotify access and refresh tokens. It is HttpOnly
 * (page scripts cannot read it), but a copy of the cookie (a stolen laptop, a
 * leaked log, a proxy) would be a copy of the Spotify session. Sealing it with a
 * secret only the server knows makes a stolen copy useless and a forged or edited
 * one detectable.
 *
 * Pure apart from node:crypto: the secret is passed in, nothing reads the
 * environment here. Format: "v2." + base64url(iv ‖ ciphertext ‖ tag).
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

export const SEALED_PREFIX = "v2.";
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** Binds a sealed value to its purpose, so it cannot be moved to another cookie. */
const PURPOSE = "sonora/spotify-connection-cookie/v1";

function keyFrom(secret: string): Buffer {
  return Buffer.from(hkdfSync("sha256", Buffer.from(secret, "utf8"), Buffer.from("sonora"), Buffer.from(PURPOSE), 32));
}

export function isSealed(raw: string | undefined): boolean {
  return typeof raw === "string" && raw.startsWith(SEALED_PREFIX);
}

export function sealCookie(plain: string, secret: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(secret), iv);
  cipher.setAAD(Buffer.from(PURPOSE));
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return SEALED_PREFIX + Buffer.concat([iv, encrypted, cipher.getAuthTag()]).toString("base64url");
}

/** The original text, or null when the value is not sealed, was changed, or the secret is wrong. */
export function openCookie(sealed: string, secret: string): string | null {
  if (!isSealed(sealed)) return null;
  try {
    const bytes = Buffer.from(sealed.slice(SEALED_PREFIX.length), "base64url");
    if (bytes.length < IV_BYTES + TAG_BYTES + 1) return null;
    const iv = bytes.subarray(0, IV_BYTES);
    const tag = bytes.subarray(bytes.length - TAG_BYTES);
    const encrypted = bytes.subarray(IV_BYTES, bytes.length - TAG_BYTES);
    const decipher = createDecipheriv("aes-256-gcm", keyFrom(secret), iv);
    decipher.setAAD(Buffer.from(PURPOSE));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
