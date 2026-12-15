import { z } from "zod";

import { ACHIEVEMENT_CATEGORIES, RARITIES } from "@/lib/achievements/types";
import { isReactionEmoji } from "@/lib/messaging/reactions";
import { avatarPublicUrl } from "@/lib/profiles/profile";

import { FEED_KINDS, type FeedItem, type FeedPage, type FeedPerson, type FeedRoom, type ListeningNowEntry, type ReactionState } from "./types";

/**
 * Turns what the database functions return into what the screens use. The database
 * has already decided what this viewer may see; this only checks the SHAPE, so a
 * surprise never reaches a screen: an item that does not fit is dropped, never half
 * drawn, and a page that is not a page is treated as "unavailable". Picture
 * addresses are built from stored paths.
 */

const ID = z.string().uuid();
const count = z.coerce.number().int().min(0);

/** Same shape the database enforces on usernames, so a name can never bend a link ("/u/<name>"). */
const USERNAME = /^[a-z0-9_]{3,24}$/;

const personSchema = z.object({
  id: ID,
  username: z.string().regex(USERNAME),
  display_name: z.string().min(1).max(80),
  avatar_path: z.string().nullable(),
});

const roomSchema = z.object({
  id: ID,
  name: z.string().min(1).max(80),
  category: z.string().min(1).max(20),
  music_source: z.enum(["sonora", "spotify", "youtube"]),
  member_count: count,
});

const achievementSchema = z.object({
  code: z.string().regex(/^[a-z][a-z0-9_]{2,40}$/),
  name: z.string().min(1).max(40),
  category: z.enum(ACHIEVEMENT_CATEGORIES),
  rarity: z.enum(RARITIES),
});

const itemSchema = z.object({
  id: ID,
  kind: z.enum(FEED_KINDS),
  created_at: z.string().min(1),
  relationship: z.enum(["self", "friend", "following"]),
  actor: personSchema,
  room: roomSchema.nullable(),
  target: personSchema.nullable(),
  achievement: achievementSchema.nullable(),
  reactions: z.record(z.string(), count),
  mine: z.array(z.string()),
});

const cursorSchema = z.object({ score: z.number().int(), id: ID });

const pageSchema = z.object({ items: z.array(z.unknown()), next: cursorSchema.nullable() });

const nowSchema = z.object({
  user: personSchema,
  relationship: z.enum(["friend", "following"]),
  room: roomSchema,
  since: z.string().min(1),
});

function person(row: z.infer<typeof personSchema>, supabaseUrl: string): FeedPerson {
  return { id: row.id, username: row.username, displayName: row.display_name, avatarUrl: avatarPublicUrl(supabaseUrl, row.avatar_path) };
}

function room(row: z.infer<typeof roomSchema>): FeedRoom {
  return { id: row.id, name: row.name, category: row.category, musicSource: row.music_source, memberCount: row.member_count };
}

/** Only the eight chat reactions, each with a count of at least one. Anything else is ignored. */
function cleanReactions(raw: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [emoji, n] of Object.entries(raw)) if (isReactionEmoji(emoji) && n > 0) out[emoji] = n;
  return out;
}

function cleanMine(raw: string[]): string[] {
  return [...new Set(raw.filter(isReactionEmoji))];
}

/** One item, or null when it is malformed or does not match what its kind needs. */
export function parseFeedItem(raw: unknown, supabaseUrl: string): FeedItem | null {
  const parsed = itemSchema.safeParse(raw);
  if (!parsed.success) return null;
  const row = parsed.data;
  // Each kind needs its own details; without them there is nothing honest to show.
  if ((row.kind === "room_opened" || row.kind === "room_joined" || row.kind === "room_listened") && !row.room) return null;
  if (row.kind === "achievement" && !row.achievement) return null;
  if (row.kind === "followed" && !row.target) return null;
  return {
    id: row.id,
    kind: row.kind,
    createdAt: row.created_at,
    relationship: row.relationship,
    actor: person(row.actor, supabaseUrl),
    room: row.room ? room(row.room) : null,
    target: row.target ? person(row.target, supabaseUrl) : null,
    achievement: row.achievement,
    reactions: cleanReactions(row.reactions),
    mine: cleanMine(row.mine),
  };
}

export function parseFeedPage(raw: unknown, supabaseUrl: string): FeedPage | null {
  const parsed = pageSchema.safeParse(raw);
  if (!parsed.success) return null;
  const items: FeedItem[] = [];
  const seen = new Set<string>();
  for (const entry of parsed.data.items) {
    const item = parseFeedItem(entry, supabaseUrl);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  return { items, next: parsed.data.next };
}

export function parseListeningNow(raw: unknown, supabaseUrl: string): ListeningNowEntry[] | null {
  if (!Array.isArray(raw)) return null;
  const out: ListeningNowEntry[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    const parsed = nowSchema.safeParse(entry);
    if (!parsed.success || seen.has(parsed.data.user.id)) continue;
    seen.add(parsed.data.user.id);
    out.push({ user: person(parsed.data.user, supabaseUrl), relationship: parsed.data.relationship, room: room(parsed.data.room), since: parsed.data.since });
  }
  return out;
}

const reactionStateSchema = z.object({ id: ID, reactions: z.record(z.string(), count), mine: z.array(z.string()) });

export function parseReactionState(raw: unknown): ReactionState | null {
  const parsed = reactionStateSchema.safeParse(raw);
  if (!parsed.success) return null;
  return { id: parsed.data.id, reactions: cleanReactions(parsed.data.reactions), mine: cleanMine(parsed.data.mine) };
}
