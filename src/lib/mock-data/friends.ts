import type { Friend, FriendInvitation, UserSummary } from "@/types/content";

import { demoUsers } from "./users";

/** DEMO CONTENT. Presence, activity lines and counts are invented. */

function person(id: string): UserSummary {
  const user = demoUsers.find((candidate) => candidate.id === id);
  if (!user) throw new Error(`Unknown demo user: ${id}`);
  return user;
}

export const friends: readonly Friend[] = [
  { ...person("u-sarah"), status: "online", statusLine: "Hosting Chill Vibes", roomId: "chill-vibes", trackId: "t-midnight-dreams" },
  { ...person("u-mike"), status: "online", statusLine: "Listening to Cosmic Echoes", trackId: "t-cosmic-echoes" },
  { ...person("u-emma"), status: "online", statusLine: "In Midnight Lounge", roomId: "midnight-lounge" },
  { ...person("u-david"), status: "online", statusLine: "Listening to Neon Nights", trackId: "t-neon-nights" },
  { ...person("u-lisa"), status: "online", statusLine: "Online" },
  { ...person("u-noah"), status: "online", statusLine: "In Chill Vibes", roomId: "chill-vibes" },
  { ...person("u-liam"), status: "online", statusLine: "In Late Night Beats", roomId: "late-night-beats" },
  { ...person("u-omar"), status: "online", statusLine: "Listening to Arctic Pulse", trackId: "t-arctic-pulse" },
  { ...person("u-sophia"), status: "away", statusLine: "Away" },
  { ...person("u-chloe"), status: "away", statusLine: "Away" },
  { ...person("u-daniel"), status: "offline", statusLine: "Last seen 3h ago" },
  { ...person("u-maya"), status: "offline", statusLine: "Last seen yesterday" },
];

export const friendInvitations: readonly FriendInvitation[] = [
  { ...person("u-ravi"), mutualFriends: 3, note: "Met in Late Night Beats" },
  { ...person("u-zoe"), mutualFriends: 1, note: "Friend of Sarah Chen" },
];
