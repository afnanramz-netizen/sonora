/**
 * Content of the build-status page. Every "ready" entry must be true of the
 * code in the repository; update this file when a phase changes the picture.
 */

export interface StatusEntry {
  readonly id: string;
  readonly title: string;
  readonly description: string;
}

export interface PendingEntry extends StatusEntry {
  readonly phase: number;
}

export const readyEntries: readonly StatusEntry[] = [
  {
    id: "interface",
    title: "Website and app interface",
    description:
      "Landing page, sign-in pages, dashboard, discover, rooms, friends, library, profile and settings, in the Arctic Night and Arctic Pearl themes. Rooms, friends, tracks, counters and activity are sample content; nothing is connected to live audio or voice.",
  },
  {
    id: "accounts",
    title: "Accounts and profiles",
    description:
      "Sign up with email confirmation, sign in, sign out, password reset and change, protected pages, and an editable profile with a picture, all backed by Supabase. Email delivery and the account database must be set up in the Supabase dashboard (docs/SUPABASE_SETUP.md).",
  },
  {
    id: "app-shell",
    title: "Application shell",
    description:
      "Next.js App Router with strict TypeScript, Tailwind CSS design tokens and a responsive viewport.",
  },
  {
    id: "boundaries",
    title: "Error, loading and not-found pages",
    description:
      "Route-level and root-level fallbacks so failures never show a blank screen.",
  },
  {
    id: "environment",
    title: "Validated environment settings",
    description:
      "Secrets are read on the server only. The app starts without any credentials.",
  },
  {
    id: "music-layer",
    title: "Licensed-music layer (rules and types)",
    description:
      "A provider-independent contract and a playback-rights check that says no unless a right is explicitly granted. No provider is connected.",
  },
  {
    id: "livekit-model",
    title: "Voice and screen-share permission model",
    description:
      "Describes what each room role may do. No LiveKit token is issued yet.",
  },
  {
    id: "checks",
    title: "Automated checks",
    description: "Lint, type checking, unit tests and a production build.",
  },
];

export const pendingEntries: readonly PendingEntry[] = [
  { id: "database", phase: 3, title: "Database for rooms, friends and chat", description: "Tables and access rules beyond profiles. Profiles and avatar storage already exist." },
  { id: "friends", phase: 5, title: "Friends", description: "Friend requests and friend lists." },
  { id: "rooms", phase: 6, title: "Rooms and invitations", description: "Public and private rooms with shareable invite links." },
  { id: "chat", phase: 7, title: "Chat and sharing", description: "Messages, reactions, images, GIFs and files." },
  { id: "voice", phase: 8, title: "Voice chat", description: "Live voice in rooms through LiveKit." },
  { id: "screenshare", phase: 9, title: "Screen sharing", description: "Share a screen with the room, with consent controls." },
  { id: "music", phase: 10, title: "Synchronized music", description: "Needs a licensed music provider, which is not chosen yet." },
  { id: "playlists", phase: 11, title: "Playlists and notifications", description: "Collaborative playlists, notifications and preferences." },
  { id: "launch", phase: 12, title: "Hardening and launch", description: "Security review, performance, accessibility and deployment." },
];
