/**
 * The reactions people can use. Kept in step with chat_reaction_allowed() and the
 * check on message_reactions in migration 11 (a test reads both and compares).
 */
export const REACTION_EMOJI = ["👍", "❤️", "😂", "🎉", "😮", "😢", "🔥", "👀"] as const;

export type ReactionEmoji = (typeof REACTION_EMOJI)[number];

export function isReactionEmoji(value: string): value is ReactionEmoji {
  return (REACTION_EMOJI as readonly string[]).includes(value);
}

/** A spoken name for a reaction (screen readers). */
export const REACTION_LABEL: Record<ReactionEmoji, string> = {
  "👍": "thumbs up",
  "❤️": "heart",
  "😂": "laughing",
  "🎉": "celebration",
  "😮": "surprised",
  "😢": "sad",
  "🔥": "fire",
  "👀": "eyes",
};
