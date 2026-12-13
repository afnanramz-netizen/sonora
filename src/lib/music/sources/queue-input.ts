/**
 * Turns what a member pastes into a queue entry, per source.
 *
 * Only the item's id (and, for YouTube, a short title the member typed) is
 * kept. SONORA never downloads or copies anything from Spotify or YouTube:
 * the id is all it needs to hand the item to that provider's own player.
 *
 * Pure functions, no network. Every link is checked against an allow-list of
 * hosts, so a pasted address can never make the app contact another site.
 */
import { getSourceCapabilities, type MusicSourceId } from "./capabilities";

export const YOUTUBE_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
export const SPOTIFY_TRACK_ID = /^[A-Za-z0-9]{22}$/;
export const QUEUE_LABEL_MAX = 80;

export interface QueueItemInput {
  readonly provider: MusicSourceId;
  readonly providerItemId: string;
  /** A title typed by the member. Null for Spotify, which never keeps text. */
  readonly label: string | null;
}

export type ParsedQueueInput =
  | { readonly ok: true; readonly item: QueueItemInput }
  | { readonly ok: false; readonly message: string };

function asUrl(raw: string): URL | null {
  for (const candidate of [raw, `https://${raw}`]) {
    try {
      const url = new URL(candidate);
      if (url.protocol === "https:" || url.protocol === "http:") return url;
    } catch {
      // try the next form
    }
  }
  return null;
}

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "www.youtube-nocookie.com",
  "youtube-nocookie.com",
]);
const YOUTUBE_SHORT_HOSTS = new Set(["youtu.be", "www.youtu.be"]);

/** The 11-character video id from a YouTube link or a bare id, or null. */
export function parseYouTubeVideoId(raw: string): string | null {
  const text = raw.trim();
  if (YOUTUBE_VIDEO_ID.test(text)) return text;

  const url = asUrl(text);
  if (!url) return null;
  const host = url.hostname.toLowerCase();
  const segments = url.pathname.split("/").filter(Boolean);

  let candidate: string | undefined;
  if (YOUTUBE_SHORT_HOSTS.has(host)) {
    candidate = segments[0];
  } else if (YOUTUBE_HOSTS.has(host)) {
    if (segments[0] === "watch") candidate = url.searchParams.get("v") ?? undefined;
    else if (["shorts", "embed", "live", "v"].includes(segments[0] ?? "")) candidate = segments[1];
  }
  return candidate && YOUTUBE_VIDEO_ID.test(candidate) ? candidate : null;
}

const SPOTIFY_OTHER_KINDS = ["album", "playlist", "artist", "episode", "show", "user"];

/** The 22-character track id from a Spotify link or URI, or null. */
export function parseSpotifyTrackId(raw: string): string | null {
  const text = raw.trim();

  const uri = /^spotify:track:([A-Za-z0-9]{22})$/.exec(text);
  if (uri) return uri[1] ?? null;

  const url = asUrl(text);
  if (!url || url.hostname.toLowerCase() !== "open.spotify.com") return null;
  const segments = url.pathname.split("/").filter(Boolean);
  // Links may start with a locale such as /intl-de/.
  const start = segments[0]?.startsWith("intl-") ? 1 : 0;
  if (segments[start] !== "track") return null;
  const id = segments[start + 1];
  return id && SPOTIFY_TRACK_ID.test(id) ? id : null;
}

/** True when a Spotify link points at something other than one track. */
function isOtherSpotifyKind(raw: string): boolean {
  const text = raw.trim();
  if (/^spotify:(album|playlist|artist|episode|show|user):/.test(text)) return true;
  const url = asUrl(text);
  if (!url || url.hostname.toLowerCase() !== "open.spotify.com") return false;
  const segments = url.pathname.split("/").filter(Boolean);
  const start = segments[0]?.startsWith("intl-") ? 1 : 0;
  return SPOTIFY_OTHER_KINDS.includes(segments[start] ?? "");
}

/** A short title typed by a member: trimmed, one line, no control characters. */
export function cleanQueueLabel(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  return cleaned.slice(0, QUEUE_LABEL_MAX).trim() || null;
}

export function parseQueueInput(
  source: MusicSourceId,
  rawInput: string,
  rawLabel?: string | null,
): ParsedQueueInput {
  const capabilities = getSourceCapabilities(source);
  if (capabilities.availability === "coming_soon") {
    return { ok: false, message: `${capabilities.label} is coming soon. Nothing can be added yet.` };
  }
  const input = rawInput.trim();
  if (!input) return { ok: false, message: "Paste a link first." };
  if (input.length > 300) return { ok: false, message: "That link is too long." };

  switch (source) {
    case "youtube": {
      const id = parseYouTubeVideoId(input);
      if (!id) {
        return {
          ok: false,
          message: "That does not look like a YouTube video link. Paste a link such as youtube.com/watch?v=… or youtu.be/…",
        };
      }
      return { ok: true, item: { provider: "youtube", providerItemId: id, label: cleanQueueLabel(rawLabel) } };
    }
    case "spotify": {
      const id = parseSpotifyTrackId(input);
      if (!id) {
        return {
          ok: false,
          message: isOtherSpotifyKind(input)
            ? "Add one track at a time. Albums, playlists, artists and podcasts are not supported."
            : "That does not look like a Spotify track link. In Spotify, choose Share, then Copy link.",
        };
      }
      return { ok: true, item: { provider: "spotify", providerItemId: id, label: null } };
    }
    default:
      return { ok: false, message: "This source cannot take new items." };
  }
}

/** Where to open an item at its provider (always a link to the provider, never a copy). */
export function externalItemUrl(provider: MusicSourceId, providerItemId: string): string | null {
  if (provider === "youtube" && YOUTUBE_VIDEO_ID.test(providerItemId)) {
    return `https://www.youtube.com/watch?v=${providerItemId}`;
  }
  if (provider === "spotify" && SPOTIFY_TRACK_ID.test(providerItemId)) {
    return `https://open.spotify.com/track/${providerItemId}`;
  }
  return null;
}
