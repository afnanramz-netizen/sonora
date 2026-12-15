/** Who a suggested person is to you. */
export type PersonRelationship = "friend" | "pending_out" | "pending_in" | "none";

export interface PersonLite {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

/** Why this person is shown. Each part is real data; a part with nothing in it is simply empty. */
export interface PersonReasons {
  /** Friends you have in common: how many, and up to three of them. */
  mutual: { count: number; people: PersonLite[] };
  /** Favourite genres or interests you share (up to three, as they wrote them). */
  tags: string[];
  /** Names of up to two open rooms you are both in. */
  rooms: string[];
  /** How many followed artists you share (a count; only when they let you see their artists). */
  artists: number;
  followsYou: boolean;
}

export interface SuggestedPerson extends PersonLite {
  bio: string | null;
  relationship: PersonRelationship;
  /** Whether you already follow them. */
  following: boolean;
  /** Whether their profile is open to followers. */
  canFollow: boolean;
  score: number;
  reasons: PersonReasons;
}

export interface PeoplePage {
  items: SuggestedPerson[];
  total: number;
}

export const PEOPLE_PAGE_SIZE = 12;
export const PEOPLE_QUERY_MAX = 60;
export const PEOPLE_GENRE_MAX = 30;
