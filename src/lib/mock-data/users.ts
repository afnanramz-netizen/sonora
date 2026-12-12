import type { MyProfile, UserSummary } from "@/types/content";

/**
 * DEMO CONTENT. These people do not exist. Names, usernames and numbers are
 * invented to make the Phase 2 interface look lived-in. Avatars are generated
 * from initials, so no photographs of real people are used or implied.
 */

export const ME_ID = "u-alex";

export const myProfile: MyProfile = {
  id: ME_ID,
  name: "Alex Rivera",
  username: "alexrivera",
  hue: 205,
  bio: "Music lover. Dreamer. Always vibing.",
  favouriteGenres: ["Electronic", "Indie", "Chill", "Lo-Fi"],
  interests: ["Late-night listening", "Hosting rooms", "Discovering new artists"],
  followers: 2400,
  following: 482,
  totalListens: 18700,
  roomsHosted: 124,
  friendsCount: 12,
  verified: false,
  memberSince: "Preview member",
};

/** Everyone who can appear in a list: friends, invitations and other listeners. */
export const demoUsers: readonly UserSummary[] = [
  { id: ME_ID, name: myProfile.name, username: myProfile.username, hue: myProfile.hue },
  { id: "u-sarah", name: "Sarah Chen", username: "sarahchen", hue: 330 },
  { id: "u-mike", name: "Mike Torres", username: "miketorres", hue: 250 },
  { id: "u-emma", name: "Emma Wilson", username: "emmawilson", hue: 190 },
  { id: "u-david", name: "David Kim", username: "davidkim", hue: 220 },
  { id: "u-lisa", name: "Lisa Park", username: "lisapark", hue: 290 },
  { id: "u-noah", name: "Noah Carter", username: "noahcarter", hue: 200 },
  { id: "u-sophia", name: "Sophia Reed", username: "sophiareed", hue: 350 },
  { id: "u-daniel", name: "Daniel Brooks", username: "danielbrooks", hue: 235 },
  { id: "u-liam", name: "Liam Foster", username: "liamfoster", hue: 175 },
  { id: "u-maya", name: "Maya Patel", username: "mayapatel", hue: 305 },
  { id: "u-omar", name: "Omar Haddad", username: "omarhaddad", hue: 215 },
  { id: "u-chloe", name: "Chloe Nguyen", username: "chloenguyen", hue: 160 },
  // Not friends yet: friend requests and other room listeners
  { id: "u-ravi", name: "Ravi Menon", username: "ravimenon", hue: 260 },
  { id: "u-zoe", name: "Zoe Alvarez", username: "zoealvarez", hue: 15 },
  { id: "u-priya", name: "Priya Nair", username: "priyanair", hue: 320 },
  { id: "u-jonas", name: "Jonas Weber", username: "jonasweber", hue: 195 },
  { id: "u-ana", name: "Ana Costa", username: "anacosta", hue: 40 },
];
