import type { CoverSpec, TrackSummary } from "@/types/content";

/**
 * DEMO CONTENT. These tracks do not exist and nothing here plays audio.
 * Titles are invented. Real music arrives only through a licensed provider
 * (Phase 10); see docs/TECHNICAL_ARCHITECTURE.md section 8.
 */

function cover(seed: number, scene: CoverSpec["scene"], hue: number, hue2: number): CoverSpec {
  return { seed, scene, hue, hue2 };
}

export const tracks: readonly TrackSummary[] = [
  { id: "t-midnight-dreams", title: "Midnight Dreams", artistId: "a-sonora-collective", album: "After Hours Signal", durationSec: 225, genre: "Electronic", plays: 2_400_000, cover: cover(11, "mountains", 232, 285) },
  { id: "t-cosmic-echoes", title: "Cosmic Echoes", artistId: "a-nova-reyes", album: "Orbit Letters", durationSec: 208, genre: "Electronic", plays: 1_800_000, cover: cover(23, "orb", 268, 205) },
  { id: "t-neon-nights", title: "Neon Nights", artistId: "a-kairo", album: "Afterglow Drive", durationSec: 242, genre: "Synthwave", plays: 1_800_000, cover: cover(35, "city", 300, 205) },
  { id: "t-lost-in-sound", title: "Lost in Sound", artistId: "a-velvet-hour", album: "Static Bloom", durationSec: 231, genre: "Indie", plays: 3_300_000, cover: cover(47, "dunes", 18, 345) },
  { id: "t-glass-skyline", title: "Glass Skyline", artistId: "a-luna-hayes", album: "Tide Notes", durationSec: 192, genre: "Chill", plays: 1_200_000, cover: cover(59, "city", 215, 190) },
  { id: "t-ocean-hours", title: "Ocean Hours", artistId: "a-luna-hayes", album: "Tide Notes", durationSec: 216, genre: "Chill", plays: 1_800_000, cover: cover(71, "waves", 195, 220) },
  { id: "t-velvet-static", title: "Velvet Static", artistId: "a-velvet-hour", album: "Static Bloom", durationSec: 178, genre: "Indie", plays: 980_000, cover: cover(83, "aurora", 330, 270) },
  { id: "t-arctic-pulse", title: "Arctic Pulse", artistId: "a-glass-atlas", album: "Polar Frequencies", durationSec: 250, genre: "Electronic", plays: 1_500_000, cover: cover(95, "mountains", 205, 190) },
  { id: "t-late-bloom", title: "Late Bloom", artistId: "a-aurora-vale", album: "Rain Window", durationSec: 200, genre: "Lo-Fi", plays: 760_000, cover: cover(107, "dunes", 335, 20) },
  { id: "t-paper-satellites", title: "Paper Satellites", artistId: "a-aurora-vale", album: "Rain Window", durationSec: 224, genre: "Indie", plays: 540_000, cover: cover(119, "stars", 250, 200) },
  { id: "t-slow-tides", title: "Slow Tides", artistId: "a-delta-moon", album: "Harbour Lights", durationSec: 261, genre: "Chill", plays: 690_000, cover: cover(131, "waves", 215, 180) },
  { id: "t-afterglow-drive", title: "Afterglow Drive", artistId: "a-kairo", album: "Afterglow Drive", durationSec: 235, genre: "Synthwave", plays: 1_100_000, cover: cover(143, "dunes", 305, 30) },
  { id: "t-quiet-frequencies", title: "Quiet Frequencies", artistId: "a-glass-atlas", album: "Polar Frequencies", durationSec: 302, genre: "Ambient", plays: 410_000, cover: cover(155, "rings", 200, 230) },
  { id: "t-starlight-parade", title: "Starlight Parade", artistId: "a-nova-reyes", album: "Orbit Letters", durationSec: 189, genre: "Electronic", plays: 870_000, cover: cover(167, "stars", 285, 215) },
  { id: "t-rain-on-chrome", title: "Rain on Chrome", artistId: "a-sonora-collective", album: "After Hours Signal", durationSec: 213, genre: "Lo-Fi", plays: 1_300_000, cover: cover(179, "aurora", 200, 255) },
  { id: "t-concrete-bloom", title: "Concrete Bloom", artistId: "a-mara-voss", album: "Skyline Hymns", durationSec: 207, genre: "Hip-Hop", plays: 920_000, cover: cover(191, "city", 25, 330) },
];
