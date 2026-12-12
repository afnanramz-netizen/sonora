import type { CoverSpec, RoomSummary } from "@/types/content";

import { ME_ID } from "./users";

/**
 * DEMO CONTENT. These rooms are not live: nobody is listening, and listener
 * counts are invented numbers. The interface labels them as demo.
 */

function cover(seed: number, scene: CoverSpec["scene"], hue: number, hue2: number): CoverSpec {
  return { seed, scene, hue, hue2 };
}

/** The room created from the Create Room dialog uses this fixed id. */
export const YOUR_ROOM_ID = "your-room";

export const rooms: readonly RoomSummary[] = [
  {
    id: "chill-vibes",
    name: "Chill Vibes",
    description: "Soft beats for easy evenings. Come as you are.",
    hostId: "u-sarah",
    category: "Chill",
    listeners: 2400,
    live: true,
    isPrivate: false,
    trackId: "t-midnight-dreams",
    cover: cover(501, "mountains", 232, 300),
    participantIds: ["u-sarah", "u-mike", "u-emma", "u-noah", "u-liam", "u-priya", "u-jonas", ME_ID],
  },
  {
    id: "midnight-lounge",
    name: "Midnight Lounge",
    description: "Slow, glowing electronica after dark.",
    hostId: "u-emma",
    category: "Music",
    listeners: 12,
    live: true,
    isPrivate: false,
    trackId: "t-midnight-dreams",
    cover: cover(513, "mountains", 215, 200),
    participantIds: ["u-emma", "u-noah", "u-jonas", "u-ana", ME_ID],
  },
  {
    id: "dreamscape",
    name: "Dreamscape",
    description: "Floating synths and wide open space.",
    hostId: "u-mike",
    category: "Music",
    listeners: 1820,
    live: true,
    isPrivate: false,
    trackId: "t-cosmic-echoes",
    cover: cover(525, "orb", 270, 215),
    participantIds: ["u-mike", "u-david", "u-lisa", "u-priya"],
  },
  {
    id: "late-night-beats",
    name: "Late Night Beats",
    description: "Lo-fi and low light for the night owls.",
    hostId: "u-daniel",
    category: "Chill",
    listeners: 18,
    live: true,
    isPrivate: false,
    trackId: "t-late-bloom",
    cover: cover(537, "dunes", 335, 20),
    participantIds: ["u-daniel", "u-liam", "u-ana"],
  },
  {
    id: "indie-collective",
    name: "Indie Collective",
    description: "New indie finds, shared one track at a time.",
    hostId: "u-sophia",
    category: "Music",
    listeners: 36,
    live: true,
    isPrivate: false,
    trackId: "t-lost-in-sound",
    cover: cover(549, "dunes", 18, 345),
    participantIds: ["u-sophia", "u-maya", "u-zoe"],
  },
  {
    id: "study-hall",
    name: "Study Hall",
    description: "Quiet focus with a gentle backbeat.",
    hostId: "u-lisa",
    category: "Focus",
    listeners: 640,
    live: true,
    isPrivate: false,
    trackId: "t-quiet-frequencies",
    cover: cover(561, "rings", 195, 235),
    participantIds: ["u-lisa", "u-omar", "u-priya"],
  },
  {
    id: "weekend-warmup",
    name: "Weekend Warm-Up",
    description: "Get the party started a little early.",
    hostId: "u-david",
    category: "Party",
    listeners: 980,
    live: true,
    isPrivate: false,
    trackId: "t-neon-nights",
    cover: cover(573, "city", 300, 205),
    participantIds: ["u-david", "u-chloe", "u-jonas"],
  },
  {
    id: "focus-flow",
    name: "Focus Flow",
    description: "Ambient textures for deep work sessions.",
    hostId: "u-omar",
    category: "Focus",
    listeners: 310,
    live: true,
    isPrivate: false,
    trackId: "t-arctic-pulse",
    cover: cover(585, "aurora", 200, 255),
    participantIds: ["u-omar", "u-ana"],
  },
  {
    id: "game-night-sounds",
    name: "Game Night Sounds",
    description: "Background scores while the squad plays.",
    hostId: "u-chloe",
    category: "Gaming",
    listeners: 74,
    live: false,
    isPrivate: false,
    trackId: "t-starlight-parade",
    cover: cover(597, "stars", 285, 215),
    participantIds: ["u-chloe", "u-maya"],
  },
  {
    id: "rooftop-sessions",
    name: "Rooftop Sessions",
    description: "Sunset sets and easy conversation.",
    hostId: "u-maya",
    category: "Party",
    listeners: 530,
    live: false,
    isPrivate: false,
    trackId: "t-afterglow-drive",
    cover: cover(609, "dunes", 305, 30),
    participantIds: ["u-maya", "u-sophia"],
  },
];

/** The id list used to prerender room pages. */
export const roomIds: readonly string[] = [...rooms.map((room) => room.id), YOUR_ROOM_ID];
