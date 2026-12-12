import type { ChatMessage } from "@/types/content";

/**
 * DEMO CONTENT. The opening chat of every demo room. Messages you type in the
 * demo stay on this page only; nothing is sent anywhere or saved.
 */
export const openingMessages: readonly ChatMessage[] = [
  { id: "m-1", authorId: "u-sarah", text: "Welcome in, everyone. Queue is open for the next hour.", minutesAgo: 14 },
  { id: "m-2", authorId: "u-mike", text: "This song is amazing! 🔥", minutesAgo: 9 },
  { id: "m-3", authorId: "u-emma", text: "Love this vibe 💜", minutesAgo: 8 },
  { id: "m-4", authorId: "u-noah", text: "The vibe here is perfect 💙", minutesAgo: 6 },
  { id: "m-5", authorId: "u-liam", text: "Can we add this to the playlist?", minutesAgo: 3 },
  { id: "m-6", authorId: "u-sarah", text: "Already done. Added to Chill Vibes.", minutesAgo: 2 },
];

/** Quick reactions offered in the room. */
export const reactionEmojis: readonly string[] = ["🔥", "💙", "✨", "🎧", "👏", "😍"];
