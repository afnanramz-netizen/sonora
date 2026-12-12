import type { ActivityItem, AppNotification } from "@/types/content";

/** DEMO CONTENT. Notifications and activity are invented. */

export const notifications: readonly AppNotification[] = [
  { id: "n-1", kind: "friend_request", title: "Ravi Menon sent a friend request", body: "Met in Late Night Beats", minutesAgo: 4, read: false },
  { id: "n-2", kind: "room_invite", title: "Sarah Chen invited you to Chill Vibes", body: "The room is live now.", minutesAgo: 18, read: false },
  { id: "n-3", kind: "activity", title: "Mike Torres is listening to Cosmic Echoes", body: "Join in from the Friends page.", minutesAgo: 42, read: true },
  { id: "n-4", kind: "system", title: "This is a design preview", body: "Everything here is demonstration content.", minutesAgo: 120, read: true },
];

export const recentActivity: readonly ActivityItem[] = [
  { id: "ac-1", userId: "u-sarah", text: "is listening to Midnight Dreams", minutesAgo: 2 },
  { id: "ac-2", userId: "u-mike", text: "joined a room · Chill Vibes", minutesAgo: 5 },
  { id: "ac-3", userId: "u-emma", text: "liked Glass Skyline", minutesAgo: 11 },
  { id: "ac-4", userId: "u-david", text: "created a playlist · Night Shift", minutesAgo: 26 },
  { id: "ac-5", userId: "u-omar", text: "is listening to Arctic Pulse", minutesAgo: 38 },
];

/** Activity on the profile page. */
export const profileActivity: readonly ActivityItem[] = [
  { id: "pa-1", userId: "u-alex", text: "hosted Midnight Lounge for 2 hours", minutesAgo: 190 },
  { id: "pa-2", userId: "u-alex", text: "added Arctic Pulse to Focus Mode", minutesAgo: 1500 },
  { id: "pa-3", userId: "u-alex", text: "joined Dreamscape", minutesAgo: 2900 },
  { id: "pa-4", userId: "u-alex", text: "followed Glass Atlas", minutesAgo: 4300 },
];
