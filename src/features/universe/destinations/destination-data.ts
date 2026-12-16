import type { ScenePerson } from "../types";

/** How many friends can stand in the ring. The page below lists all of them. */
export const FRIEND_FIGURES = 8;

interface FriendLike {
  readonly userId: string;
  readonly username: string;
  readonly displayName: string;
  readonly avatarUrl: string | null;
}

/** Real friends as figures, in the order the page lists them. Nobody is added. */
export function friendFigures(friends: readonly FriendLike[]): ScenePerson[] {
  return friends.slice(0, FRIEND_FIGURES).map((friend) => ({ id: friend.userId, name: friend.displayName, username: friend.username, avatarUrl: friend.avatarUrl, relation: "friend" }));
}

/** One true line about the friends page: counts taken from the same list the page shows. */
export function friendsCaption(friends: number, requests: number): string {
  const first = friends === 0 ? "No friends yet" : `${friends} ${friends === 1 ? "friend" : "friends"}`;
  const second = requests === 0 ? "" : ` · ${requests} ${requests === 1 ? "request" : "requests"} waiting`;
  return first + second;
}

/** Puts the keyboard in the page's own search box (the gallery's centre is a second way to reach it). */
export function focusSearch(): void {
  const box = document.querySelector<HTMLInputElement>("main input[type='search'], main input[role='searchbox'], main form input");
  box?.focus({ preventScroll: false });
}

/** Brings the page's results (or what is popular) into view. */
export function showResults(): void {
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.querySelector("main [role='tabpanel']")?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
}
