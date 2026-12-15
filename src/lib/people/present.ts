import type { PersonLite, PersonRelationship, SuggestedPerson } from "./types";

/** A list of names in plain English: "Mira", "Mira and Jonas", "Mira, Jonas and Leila". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export interface ReasonLine {
  kind: "mutual" | "tags" | "rooms" | "artists" | "follows_you";
  text: string;
}

/**
 * The reasons a person is shown, each as one short sentence, strongest first. Only
 * reasons that are real appear; a person with no reason has no lines (and is never
 * suggested, only found by a search).
 */
export function reasonLines(person: SuggestedPerson): ReasonLine[] {
  const lines: ReasonLine[] = [];
  const { mutual, tags, rooms, artists, followsYou } = person.reasons;
  if (mutual.count > 0) {
    const names = mutual.people.map((p) => p.displayName);
    const more = mutual.count - names.length;
    const who = joinNames(names) + (more > 0 ? ` and ${more} more` : "");
    lines.push({ kind: "mutual", text: `${mutual.count} ${mutual.count === 1 ? "friend" : "friends"} in common: ${who}` });
  }
  if (tags.length > 0) lines.push({ kind: "tags", text: `You both like ${joinNames(tags)}` });
  if (rooms.length > 0) lines.push({ kind: "rooms", text: `You are both in ${joinNames(rooms)}` });
  if (artists > 0) lines.push({ kind: "artists", text: `${artists} favourite ${artists === 1 ? "artist" : "artists"} in common` });
  if (followsYou) lines.push({ kind: "follows_you", text: "Follows you" });
  return lines;
}

export const RELATIONSHIP_TEXT: Record<PersonRelationship, string> = {
  friend: "Friends",
  pending_out: "Request sent",
  pending_in: "Wants to be friends",
  none: "",
};

/** The first names of the mutual friends, for a compact line. */
export function mutualNames(people: readonly PersonLite[]): string[] {
  return people.map((p) => p.displayName);
}

/** The popular genres offered as quick filters: your own first (they are the most useful), then any others, each once. */
export function genreChoices(own: readonly string[], limit = 8): string[] {
  const out: string[] = [];
  for (const tag of own) {
    const clean = tag.trim();
    if (clean !== "" && !out.some((t) => t.toLowerCase() === clean.toLowerCase())) out.push(clean);
    if (out.length >= limit) break;
  }
  return out;
}
