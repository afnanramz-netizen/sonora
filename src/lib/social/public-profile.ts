import { z } from "zod";

import { avatarPublicUrl } from "@/lib/profiles/profile";

import { ACHIEVEMENT_CATEGORIES, RARITIES } from "@/lib/achievements/types";

import { parsePrivacy } from "./privacy";
import { profileCoverPublicUrl } from "./profile-cover";
import type { BlockedPerson, FollowPerson, FullProfile, LimitedProfile, PersonLite, PublicProfile, RecentPlay } from "./types";

/**
 * Turns what the database function get_profile returns into what the screens use.
 * The database has already decided what this viewer may see; this only checks the
 * shape (so a surprise never reaches a screen) and builds picture addresses from
 * stored paths. Anything that does not fit becomes null: a profile that cannot be
 * read is shown as "not found", never half drawn.
 */

const ID = z.string().uuid();
const RELATIONSHIP = z.enum(["self", "friend", "pending_out", "pending_in", "none"]);

const personSchema = z.object({
  id: ID,
  username: z.string().min(1).max(40),
  display_name: z.string().min(1).max(80),
  avatar_path: z.string().nullable(),
});

const limitedSchema = personSchema.extend({
  limited: z.literal(true),
  relationship: RELATIONSHIP,
  friendship_id: ID.nullable(),
});

const count = z.coerce.number().int().min(0);

const fullSchema = personSchema.extend({
  limited: z.literal(false),
  cover_path: z.string().nullable(),
  bio: z.string().nullable(),
  favorite_genres: z.array(z.string()).nullable(),
  listening_interests: z.array(z.string()).nullable(),
  created_at: z.string(),
  relationship: RELATIONSHIP,
  friendship_id: ID.nullable(),
  following: z.boolean(),
  followed_by: z.boolean(),
  can_follow: z.boolean(),
  counts: z.object({ friends: count, followers: count, following: count }),
  mutual: z.object({ count, people: z.array(personSchema) }),
  artists: z.array(z.string().regex(/^[A-Za-z0-9]{22}$/)).nullable(),
  recent: z
    .array(z.object({ provider: z.enum(["spotify", "youtube", "sonora"]), id: z.string().min(1).max(64), played_at: z.string() }))
    .nullable(),
  achievements: z
    .array(z.object({ code: z.string().regex(/^[a-z][a-z0-9_]{2,40}$/), name: z.string().min(1).max(40), category: z.enum(ACHIEVEMENT_CATEGORIES), rarity: z.enum(RARITIES), unlocked_at: z.string() }))
    .nullable()
    .optional(),
  achievement_count: count.nullable().optional(),
  privacy: z.unknown().nullable(),
});

function person(row: z.infer<typeof personSchema>, supabaseUrl: string): PersonLite {
  return { id: row.id, username: row.username, displayName: row.display_name, avatarUrl: avatarPublicUrl(supabaseUrl, row.avatar_path) };
}

export function parsePublicProfile(raw: unknown, supabaseUrl: string): PublicProfile | null {
  if (typeof raw !== "object" || raw === null) return null;

  if ((raw as { limited?: unknown }).limited === true) {
    const parsed = limitedSchema.safeParse(raw);
    if (!parsed.success) return null;
    const row = parsed.data;
    const limited: LimitedProfile = { limited: true, ...person(row, supabaseUrl), relationship: row.relationship, friendshipId: row.friendship_id };
    return limited;
  }

  const parsed = fullSchema.safeParse(raw);
  if (!parsed.success) return null;
  const row = parsed.data;
  const recent: RecentPlay[] | null = row.recent === null ? null : row.recent.map((entry) => ({ provider: entry.provider, id: entry.id, playedAt: entry.played_at }));
  const full: FullProfile = {
    limited: false,
    ...person(row, supabaseUrl),
    coverUrl: profileCoverPublicUrl(supabaseUrl, row.cover_path),
    bio: row.bio ?? "",
    favoriteGenres: row.favorite_genres ?? [],
    listeningInterests: row.listening_interests ?? [],
    createdAt: row.created_at,
    relationship: row.relationship,
    friendshipId: row.friendship_id,
    following: row.following,
    followedBy: row.followed_by,
    canFollow: row.can_follow,
    counts: row.counts,
    mutual: { count: row.mutual.count, people: row.mutual.people.map((p) => person(p, supabaseUrl)) },
    artistIds: row.artists,
    recent,
    achievements: row.achievements ? row.achievements.map((badge) => ({ code: badge.code, name: badge.name, category: badge.category, rarity: badge.rarity, unlockedAt: badge.unlocked_at })) : null,
    achievementCount: row.achievements ? (row.achievement_count ?? row.achievements.length) : null,
    privacy: row.relationship === "self" ? parsePrivacy(row.privacy) : null,
  };
  return full;
}

const followRowSchema = personSchema.omit({ id: true }).extend({ user_id: ID, followed_at: z.string(), is_friend: z.boolean() });
const blockRowSchema = personSchema.omit({ id: true }).extend({ user_id: ID, blocked_at: z.string() });

/** Rows of list_my_follows. A row that does not fit is skipped, never shown half drawn. */
export function parseFollowRows(raw: unknown, supabaseUrl: string): FollowPerson[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    const parsed = followRowSchema.safeParse(entry);
    if (!parsed.success) return [];
    const row = parsed.data;
    return [{ id: row.user_id, username: row.username, displayName: row.display_name, avatarUrl: avatarPublicUrl(supabaseUrl, row.avatar_path), followedAt: row.followed_at, isFriend: row.is_friend }];
  });
}

/** Rows of list_blocks. */
export function parseBlockRows(raw: unknown, supabaseUrl: string): BlockedPerson[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    const parsed = blockRowSchema.safeParse(entry);
    if (!parsed.success) return [];
    const row = parsed.data;
    return [{ id: row.user_id, username: row.username, displayName: row.display_name, avatarUrl: avatarPublicUrl(supabaseUrl, row.avatar_path), blockedAt: row.blocked_at }];
  });
}

/** A username as typed in an address: lower case, 3 to 24 letters, digits or underscores. */
export function parseUsernameParam(raw: string): string | null {
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const name = decoded.replace(/^@/, "").trim().toLowerCase();
  return /^[a-z0-9_]{3,24}$/.test(name) ? name : null;
}
