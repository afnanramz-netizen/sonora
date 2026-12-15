/**
 * Content of the public status page. Every "working" entry must be true of the
 * code in the repository, and every "limit" must be a real, current limit; update
 * this file when a phase changes the picture. (It was written in Phase 1 and was
 * out of date for a long time; Phase 11 replaced it.) It says nothing about how
 * the site is configured.
 */

export interface StatusEntry {
  readonly id: string;
  readonly title: string;
  readonly description: string;
}

export const readyEntries: readonly StatusEntry[] = [
  {
    id: "accounts",
    title: "Accounts and profiles",
    description:
      "Sign up with email confirmation, sign in, password reset and change, a profile with a picture and cover, and privacy settings that decide who sees what.",
  },
  {
    id: "rooms",
    title: "Listening rooms",
    description:
      "Public and private rooms, invitations and invite links, members and moderators, a shared queue, and a public room list with search, tags and reporting.",
  },
  {
    id: "music",
    title: "Listening together",
    description:
      "YouTube rooms play in sync for everyone (they are private by YouTube's rules). Spotify rooms share the queue while each person plays on their own Spotify Premium account. Search, library, playlists and a player work across both.",
  },
  {
    id: "voice",
    title: "Voice chat and screen sharing",
    description:
      "Live voice for up to 8 people in a room and screen sharing for up to 6 viewers, directly between browsers. Some strict networks (certain offices, schools and mobile carriers) need a relay server to connect.",
  },
  {
    id: "chat",
    title: "Messaging",
    description:
      "Room chat and private conversations with replies, reactions, emoji, stickers, GIFs, files and pinned messages.",
  },
  {
    id: "social",
    title: "Friends and community",
    description:
      "Friends, follows and blocks, people suggestions with their reasons, a social feed, listening insights, achievements, and notifications in the bell.",
  },
];

export const pendingEntries: readonly StatusEntry[] = [
  {
    id: "sonora-music",
    title: "SONORA Music",
    description: "SONORA's own licensed library is not available; the source is shown as coming soon.",
  },
  {
    id: "sample-content",
    title: "Some Home cards are examples",
    description: "A few cards on Home (such as friends online and recommended rooms) still show sample content and say so.",
  },
  {
    id: "notifications",
    title: "Email and phone alerts",
    description: "Notifications appear in the app only. There are no emails or push alerts for them yet.",
  },
  {
    id: "scale",
    title: "Large crowds",
    description: "SONORA is being hardened for real use. It has not been load tested, so no capacity is promised yet.",
  },
];
