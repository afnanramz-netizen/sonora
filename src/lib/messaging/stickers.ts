/**
 * The built-in stickers. Each is drawn by the app (src/features/messaging/components/sticker-art.tsx)
 * from this description, so a sticker is only ever an id: no picture address, no upload, nothing
 * to host. The database holds the same list (chat_sticker_allowed in migration 12) and refuses any
 * other id; a test compares the two lists.
 */
export type StickerIcon = "wave" | "smile" | "heart" | "flame" | "note" | "bolt" | "star" | "check" | "phones" | "moon" | "clock" | "replay";

export interface StickerDef {
  readonly id: string;
  /** What a screen reader says. */
  readonly label: string;
  /** One or two short lines, drawn big. */
  readonly lines: readonly [string] | readonly [string, string];
  /** The two colours of the sticker's gradient. */
  readonly from: string;
  readonly to: string;
  readonly icon: StickerIcon;
  /** A little tilt, in degrees, like a sticker stuck on by hand. */
  readonly tilt: number;
}

export const STICKERS: readonly StickerDef[] = [
  { id: "yo", label: "Yo!", lines: ["YO!"], from: "#38bdf8", to: "#0369a1", icon: "wave", tilt: -4 },
  { id: "lol", label: "LOL", lines: ["LOL"], from: "#fbbf24", to: "#d97706", icon: "smile", tilt: 3 },
  { id: "love", label: "Love", lines: ["LOVE"], from: "#fb7185", to: "#be123c", icon: "heart", tilt: -3 },
  { id: "fire", label: "Fire", lines: ["FIRE"], from: "#fb923c", to: "#dc2626", icon: "flame", tilt: 4 },
  { id: "vibes", label: "Good vibes", lines: ["GOOD", "VIBES"], from: "#a78bfa", to: "#6d28d9", icon: "note", tilt: -5 },
  { id: "hype", label: "Hype", lines: ["HYPE"], from: "#f472b6", to: "#a21caf", icon: "bolt", tilt: 5 },
  { id: "gg", label: "GG", lines: ["GG"], from: "#34d399", to: "#047857", icon: "star", tilt: -3 },
  { id: "thanks", label: "Thanks", lines: ["THANKS"], from: "#2dd4bf", to: "#0f766e", icon: "heart", tilt: 3 },
  { id: "wow", label: "Wow", lines: ["WOW"], from: "#facc15", to: "#ca8a04", icon: "star", tilt: -4 },
  { id: "no-way", label: "No way", lines: ["NO", "WAY"], from: "#f87171", to: "#b91c1c", icon: "bolt", tilt: 4 },
  { id: "ok", label: "OK", lines: ["OK"], from: "#4ade80", to: "#15803d", icon: "check", tilt: -3 },
  { id: "brb", label: "Be right back", lines: ["BRB"], from: "#94a3b8", to: "#475569", icon: "clock", tilt: 3 },
  { id: "sleepy", label: "Sleepy", lines: ["SLEEPY"], from: "#818cf8", to: "#3730a3", icon: "moon", tilt: -4 },
  { id: "dance", label: "Dance", lines: ["DANCE"], from: "#e879f9", to: "#86198f", icon: "note", tilt: 5 },
  { id: "cool", label: "Cool", lines: ["COOL"], from: "#22d3ee", to: "#0e7490", icon: "star", tilt: -3 },
  { id: "sorry", label: "Sorry", lines: ["SORRY"], from: "#fda4af", to: "#9f1239", icon: "heart", tilt: 3 },
  { id: "miss-you", label: "Miss you", lines: ["MISS", "YOU"], from: "#fb7185", to: "#7e22ce", icon: "heart", tilt: -4 },
  { id: "good-song", label: "Good song", lines: ["GOOD", "SONG"], from: "#60a5fa", to: "#1d4ed8", icon: "note", tilt: 4 },
  { id: "turn-it-up", label: "Turn it up", lines: ["TURN", "IT UP"], from: "#fb923c", to: "#9a3412", icon: "phones", tilt: -5 },
  { id: "replay", label: "Play it again", lines: ["REPLAY"], from: "#a3e635", to: "#4d7c0f", icon: "replay", tilt: 3 },
];

export const STICKER_IDS: readonly string[] = STICKERS.map((sticker) => sticker.id);

const BY_ID = new Map(STICKERS.map((sticker) => [sticker.id, sticker]));

export function stickerById(id: string | null | undefined): StickerDef | null {
  return id ? (BY_ID.get(id) ?? null) : null;
}
