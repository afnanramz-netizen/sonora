/**
 * The camera journey: seven stations in one world, and how far along them a scroll position is. Pure numbers and
 * words: no three.js, no browser. This is the part every device needs, phones included; where the camera stands
 * for each station is worked out in views.ts, which only the 3D scene loads.
 *
 * The stations are views and ways in. They are not copies of the app's pages: each one links to the real page.
 */
export interface Station {
  readonly id: "universe" | "rooms" | "discover" | "friends" | "library" | "listening" | "everything";
  /** The id of its place on the page, so a link (`/#journey-discover`) can open the journey there. */
  readonly anchor: string;
  /** Short name for the journey's own list. */
  readonly label: string;
  readonly title: string;
  readonly text: string;
  /** The real destination. */
  readonly href: string;
  readonly action: string;
  /** True where the 3D shows an illustration of a signed-in page, not the visitor's own data. */
  readonly illustration: boolean;
  /** Where its words sit on a wide screen: beside the scene, or above it. */
  readonly words: "side" | "top";
  /** A second way on from here: the closing station leads to the final scene at the foot of the page. */
  readonly onward?: { readonly href: string; readonly action: string };
}

/** The id of the final scene (the footer's sound sculpture), where the journey ends. */
export const FINALE_ANCHOR = "finale";

export const STATIONS: readonly Station[] = [
  { id: "universe", anchor: "journey-start", label: "Universe", title: "The Social Sound Universe", text: "", href: "/", action: "", illustration: false, words: "top" },
  { id: "rooms", anchor: "journey-rooms", label: "Rooms", title: "Listening rooms", text: "Three kinds of room, one for every mood. Point at a room to preview it, or pick one by name below.", href: "/rooms", action: "Browse rooms", illustration: false, words: "top" },
  { id: "discover", anchor: "journey-discover", label: "Discover", title: "Discover", text: "Search songs, artists, albums and playlists from YouTube and Spotify in one place.", href: "/discover", action: "Open Discover", illustration: true, words: "side" },
  { id: "friends", anchor: "journey-friends", label: "Friends", title: "Friends", text: "Add people by username, then invite them into your rooms.", href: "/friends", action: "Open Friends", illustration: true, words: "side" },
  { id: "library", anchor: "journey-library", label: "Library", title: "Your library", text: "Liked songs, playlists, saved albums and followed artists, kept together.", href: "/library", action: "Open your library", illustration: true, words: "side" },
  { id: "listening", anchor: "journey-listening", label: "Listening", title: "Listening together", text: "Inside a room there is one queue, and everyone hears the same moment. Nothing joins by itself: you choose a room first.", href: "/rooms", action: "Find a room", illustration: false, words: "side" },
  { id: "everything", anchor: "journey-everything", label: "Everything", title: "One universe", text: "Rooms, music, friends and your library are places in the same world. Start anywhere.", href: "#journey-start", action: "Back to the start", illustration: false, words: "top", onward: { href: `#${FINALE_ANCHOR}`, action: "See where it ends" } },
];

export const LAST_STATION = STATIONS.length - 1;

/** Each station owns this share of a screen of scrolling (the CSS in globals.css uses the same number). */
export const SLICE_SVH = 90;

/** The camera rests for the first part of a station's slice (while its words are read), then travels. */
export const REST = 0.28;

export type PlaceId = "discover" | "friends" | "library";
export const PLACE_STATION: Readonly<Record<PlaceId, number>> = { discover: 2, friends: 3, library: 4 };
export const PLACE_HREF: Readonly<Record<PlaceId, string>> = { discover: "/discover", friends: "/friends", library: "/library" };

export const clamp01 = (value: number) => Math.min(Math.max(value, 0), 1);
/** Starts and stops with no speed and no jolt (Perlin's "smootherstep"). */
export const ease = (x: number) => x * x * x * (x * (x * 6 - 15) + 10);

/**
 * From "how far through the page's journey" (0 to 6, a station per whole number) to where the camera should be.
 * Within each slice the camera rests, then eases across: it never moves at constant speed and never jumps.
 */
export function journeyT(raw: number): number {
  const bounded = Math.min(Math.max(raw, 0), LAST_STATION);
  const station = Math.min(Math.floor(bounded), LAST_STATION - 1);
  const local = bounded - station;
  return station + ease(clamp01((local - REST) / (1 - REST)));
}

/** Which station's words are showing: they change when the camera is about half way there. */
export function activeStation(raw: number): number {
  return Math.min(Math.max(Math.floor(raw + 1 - (REST + (1 - REST) / 2)), 0), LAST_STATION);
}

/** How far through the journey a scroll position is, given where each station's anchor sits on the page. */
export function progressAt(scrollY: number, anchors: readonly number[]): number {
  if (anchors.length < 2 || scrollY <= anchors[0]!) return 0;
  for (let i = 0; i < anchors.length - 1; i++) {
    const from = anchors[i]!;
    const to = anchors[i + 1]!;
    if (scrollY < to) return i + (to > from ? (scrollY - from) / (to - from) : 0);
  }
  return anchors.length - 1;
}
