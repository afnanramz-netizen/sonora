/**
 * Content of the Phase 1 status page. Every "ready" entry must be true of the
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
  { id: "interface", phase: 2, title: "Website and app interface", description: "Landing page, dashboard and listening-room design." },
  { id: "database", phase: 3, title: "Database and access rules", description: "Supabase tables and Row Level Security." },
  { id: "accounts", phase: 4, title: "Accounts and profiles", description: "Sign up, sign in and profile pages." },
  { id: "friends", phase: 5, title: "Friends", description: "Friend requests and friend lists." },
  { id: "rooms", phase: 6, title: "Rooms and invitations", description: "Public and private rooms with shareable invite links." },
  { id: "chat", phase: 7, title: "Chat and sharing", description: "Messages, reactions, images, GIFs and files." },
  { id: "voice", phase: 8, title: "Voice chat", description: "Live voice in rooms through LiveKit." },
  { id: "screenshare", phase: 9, title: "Screen sharing", description: "Share a screen with the room, with consent controls." },
  { id: "music", phase: 10, title: "Synchronized music", description: "Needs a licensed music provider, which is not chosen yet." },
  { id: "playlists", phase: 11, title: "Playlists and notifications", description: "Collaborative playlists, notifications and preferences." },
  { id: "launch", phase: 12, title: "Hardening and launch", description: "Security review, performance, accessibility and deployment." },
];
