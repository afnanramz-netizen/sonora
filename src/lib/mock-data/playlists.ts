import type {
  AlbumSummary,
  Collection,
  CoverSpec,
  GenreSummary,
  PlaylistSummary,
} from "@/types/content";

import { ME_ID } from "./users";

/** DEMO CONTENT. Playlists, albums and collections are invented. */

function cover(seed: number, scene: CoverSpec["scene"], hue: number, hue2: number): CoverSpec {
  return { seed, scene, hue, hue2 };
}

export const playlists: readonly PlaylistSummary[] = [
  {
    id: "p-chill-vibes",
    title: "Chill Vibes",
    description: "Soft edges for slow evenings.",
    ownerId: ME_ID,
    trackIds: ["t-glass-skyline", "t-ocean-hours", "t-slow-tides", "t-late-bloom"],
    trackCount: 248,
    cover: cover(211, "waves", 205, 285),
  },
  {
    id: "p-workout",
    title: "Workout",
    description: "High tempo, no excuses.",
    ownerId: ME_ID,
    trackIds: ["t-neon-nights", "t-starlight-parade", "t-concrete-bloom"],
    trackCount: 162,
    cover: cover(223, "city", 25, 330),
  },
  {
    id: "p-focus-mode",
    title: "Focus Mode",
    description: "Deep work, gently lit.",
    ownerId: ME_ID,
    trackIds: ["t-quiet-frequencies", "t-arctic-pulse", "t-rain-on-chrome"],
    trackCount: 123,
    cover: cover(235, "rings", 195, 235),
  },
  {
    id: "p-party-mix",
    title: "Party Mix",
    description: "For when the room gets loud.",
    ownerId: ME_ID,
    trackIds: ["t-cosmic-echoes", "t-lost-in-sound", "t-afterglow-drive"],
    trackCount: 212,
    cover: cover(247, "dunes", 335, 25),
  },
  {
    id: "p-study-beats",
    title: "Study Beats",
    description: "Lo-fi for long chapters.",
    ownerId: ME_ID,
    trackIds: ["t-late-bloom", "t-rain-on-chrome", "t-paper-satellites"],
    trackCount: 72,
    cover: cover(259, "aurora", 175, 255),
  },
  {
    id: "p-late-night-drive",
    title: "Late Night Drive",
    description: "Headlights, empty roads, synths.",
    ownerId: ME_ID,
    trackIds: ["t-neon-nights", "t-afterglow-drive", "t-midnight-dreams"],
    trackCount: 54,
    cover: cover(271, "city", 285, 205),
  },
  {
    id: "p-liked-songs",
    title: "Liked Songs",
    description: "Everything you have saved.",
    ownerId: ME_ID,
    trackIds: ["t-midnight-dreams", "t-glass-skyline", "t-arctic-pulse", "t-ocean-hours"],
    trackCount: 423,
    cover: cover(283, "orb", 225, 270),
  },
  {
    id: "p-my-playlist",
    title: "My Playlist",
    description: "Whatever is on repeat this week.",
    ownerId: ME_ID,
    trackIds: ["t-lost-in-sound", "t-velvet-static", "t-cosmic-echoes"],
    trackCount: 38,
    cover: cover(295, "stars", 255, 200),
  },
];

export const albums: readonly AlbumSummary[] = [
  { id: "al-after-hours-signal", title: "After Hours Signal", artistId: "a-sonora-collective", year: 2026, trackCount: 11, cover: cover(311, "mountains", 232, 285) },
  { id: "al-tide-notes", title: "Tide Notes", artistId: "a-luna-hayes", year: 2025, trackCount: 9, cover: cover(323, "waves", 195, 220) },
  { id: "al-static-bloom", title: "Static Bloom", artistId: "a-velvet-hour", year: 2026, trackCount: 12, cover: cover(335, "dunes", 345, 18) },
  { id: "al-polar-frequencies", title: "Polar Frequencies", artistId: "a-glass-atlas", year: 2025, trackCount: 8, cover: cover(347, "rings", 205, 190) },
  { id: "al-afterglow-drive", title: "Afterglow Drive", artistId: "a-kairo", year: 2024, trackCount: 10, cover: cover(359, "city", 300, 205) },
  { id: "al-orbit-letters", title: "Orbit Letters", artistId: "a-nova-reyes", year: 2026, trackCount: 10, cover: cover(371, "orb", 268, 205) },
];

/** Featured banners on Discover. */
export const collections: readonly Collection[] = [
  { id: "c-arctic-pulse", title: "Arctic Pulse", subtitle: "Curated for you", cover: cover(401, "mountains", 205, 195) },
  { id: "c-electronic-vibes", title: "Electronic Vibes", subtitle: "Pulse, glow and glide", cover: cover(413, "orb", 270, 205) },
  { id: "c-chill-beats", title: "Chill Beats", subtitle: "Unwind with friends", cover: cover(425, "dunes", 335, 25) },
];

export const genres: readonly GenreSummary[] = [
  { id: "g-chill", name: "Chill", hue: 205, icon: "chill" },
  { id: "g-electronic", name: "Electronic", hue: 175, icon: "electronic" },
  { id: "g-indie", name: "Indie", hue: 215, icon: "indie" },
  { id: "g-hiphop", name: "Hip-Hop", hue: 275, icon: "hiphop" },
  { id: "g-lofi", name: "Lo-Fi", hue: 235, icon: "lofi" },
  { id: "g-ambient", name: "Ambient", hue: 195, icon: "ambient" },
];
