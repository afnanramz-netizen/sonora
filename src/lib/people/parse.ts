import { z } from "zod";

import { avatarPublicUrl } from "@/lib/profiles/profile";

import type { PeoplePage, PersonLite, SuggestedPerson } from "./types";

/**
 * Turns what discover_people returns into what the screen uses. The database has
 * already decided who may be shown and why; this only checks the SHAPE, so a
 * surprise never reaches a screen: a person that does not fit is dropped, and a
 * username that could bend a link ("/u/<name>") is refused.
 */

const USERNAME = /^[a-z0-9_]{3,24}$/;
const personRow = z.object({
  id: z.string().uuid(),
  username: z.string().regex(USERNAME),
  display_name: z.string().min(1).max(80),
  avatar_path: z.string().nullable(),
});
const count = z.coerce.number().int().min(0);

const itemRow = personRow.extend({
  bio: z.string().max(200).nullable(),
  relationship: z.enum(["friend", "pending_out", "pending_in", "none"]),
  following: z.boolean(),
  can_follow: z.boolean(),
  score: count,
  reasons: z.object({
    mutual: z.object({ count, people: z.array(personRow) }),
    tags: z.array(z.string().min(1).max(40)),
    rooms: z.array(z.string().min(1).max(80)),
    artists: count,
    follows_you: z.boolean(),
  }),
});

const pageRow = z.object({ total: count, items: z.array(z.unknown()) });

function lite(row: z.infer<typeof personRow>, supabaseUrl: string): PersonLite {
  return { id: row.id, username: row.username, displayName: row.display_name, avatarUrl: avatarPublicUrl(supabaseUrl, row.avatar_path) };
}

export function parsePeoplePage(raw: unknown, supabaseUrl: string): PeoplePage | null {
  const page = pageRow.safeParse(raw);
  if (!page.success) return null;
  const items: SuggestedPerson[] = [];
  const seen = new Set<string>();
  for (const entry of page.data.items) {
    const parsed = itemRow.safeParse(entry);
    if (!parsed.success || seen.has(parsed.data.id)) continue;
    seen.add(parsed.data.id);
    const row = parsed.data;
    items.push({
      ...lite(row, supabaseUrl),
      bio: row.bio && row.bio.trim() !== "" ? row.bio : null,
      relationship: row.relationship,
      following: row.following,
      canFollow: row.can_follow,
      score: row.score,
      reasons: {
        mutual: { count: row.reasons.mutual.count, people: row.reasons.mutual.people.map((p) => lite(p, supabaseUrl)) },
        tags: row.reasons.tags,
        rooms: row.reasons.rooms,
        artists: row.reasons.artists,
        followsYou: row.reasons.follows_you,
      },
    });
  }
  return { items, total: page.data.total };
}
