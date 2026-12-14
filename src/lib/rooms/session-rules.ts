/**
 * The rules for keeping a listening room going while someone moves around the
 * app (Phase 7, addition "keep the room going"). Plain functions with no
 * browser in them, so they can be tested without one.
 *
 * Why these rules exist: YouTube only allows its player while it is visible
 * (at least 200 by 200 pixels, with nothing in front of it) and never as
 * background audio. So "keep the music going" cannot mean "hide the video and
 * keep the sound". It means: the video sits in the room page while that part of
 * the page is on screen, and becomes a small floating window as soon as it is
 * not, so it is always visible while it plays. See docs/PHASE7_VOICE_CHAT.md.
 */

/** Where the room's video is drawn right now. */
export type VideoMode =
  /** On top of the empty box in the room page (it looks like part of the page). */
  | "inline"
  /** A small window floating clear of the bars, always fully on screen. */
  | "floating"
  /** Nowhere: there is no video to show and the room page is not in view. */
  | "hidden";

/** The video goes into the page when at least this much of its box is on screen... */
export const SLOT_ENTER_RATIO = 0.6;
/** ...and out again when less than this is. The gap stops it flickering at the edge. */
export const SLOT_LEAVE_RATIO = 0.5;

/** Whether the page's video box counts as "on screen", with a little hysteresis. */
export function nextSlotInView(previous: boolean, visibleRatio: number): boolean {
  return visibleRatio >= (previous ? SLOT_LEAVE_RATIO : SLOT_ENTER_RATIO);
}

export function chooseVideoMode(input: { slotInView: boolean; hasVideo: boolean }): VideoMode {
  if (input.slotInView) return "inline";
  return input.hasVideo ? "floating" : "hidden";
}

/**
 * Where the floating video window goes. At the bottom, clear of SONORA's bars,
 * unless the floating voice panel is open on a small screen: the panel would
 * cover it there, and nothing may be in front of the player, so the video moves
 * to the top instead.
 */
export function dockSide(input: { floatingVoiceOpen: boolean; compactScreen: boolean }): "bottom" | "top" {
  return input.floatingVoiceOpen && input.compactScreen ? "top" : "bottom";
}

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Where to put the video so it lies exactly over the page's box. `slot` is the
 * box as the browser reports it for the screen; `base` is the corner of the
 * element the video is positioned against, measured the same way. Whole pixels
 * only, so a half-pixel wobble never counts as movement.
 */
export function boxOverSlot(slot: Box, base: { left: number; top: number }): Box {
  return {
    left: Math.round(slot.left - base.left),
    top: Math.round(slot.top - base.top),
    width: Math.round(slot.width),
    height: Math.round(slot.height),
  };
}

export function sameBox(a: Box | null, b: Box | null): boolean {
  if (a === null || b === null) return a === b;
  return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;
}

/** A box with no size is a page that is hidden (Next.js keeps the page you left, out of sight). */
export function isUsableBox(box: Box): boolean {
  return box.width >= 1 && box.height >= 1;
}

/** What the person would lose if the session ended now. Used only to say so when it ends. */
export function sessionInUse(input: { voicePhase: "idle" | "joining" | "active" | "leaving"; hasVideo: boolean; screenActive?: boolean }): boolean {
  return input.voicePhase === "joining" || input.voicePhase === "active" || input.hasVideo || input.screenActive === true;
}

/**
 * What opening a room page does to the session.
 * - "start": no session yet, so this room becomes it.
 * - "same": this room already is the session (coming back to the page).
 * - "switch": another room was the session. One room at a time: it is replaced.
 */
export function decideEnter(currentRoomId: string | null, nextRoomId: string): "start" | "same" | "switch" {
  if (currentRoomId === null) return "start";
  return currentRoomId === nextRoomId ? "same" : "switch";
}

/**
 * The floating voice controls (the pill and the panel) show everywhere except
 * on the room's own page, which has voice built into the page. They only show
 * while the person is in voice: a room that is merely being looked at puts
 * nothing over the other pages.
 */
export function floatingVoiceVisible(input: { onRoomPage: boolean; voicePhase: "idle" | "joining" | "active" | "leaving" }): boolean {
  return !input.onRoomPage && input.voicePhase !== "idle";
}

/** Whether an address is the page of this room. The address has no query or hash part. */
export function isRoomPage(pathname: string, roomId: string): boolean {
  return pathname === `/rooms/${roomId}` || pathname === `/rooms/${roomId}/`;
}

/** How much of the screen the floating video window takes, measured from the nearest screen edge. */
export interface DockEdge {
  readonly side: "bottom" | "top";
  /** Pixels from that screen edge to the window's far edge (the one facing the middle of the screen). */
  readonly px: number;
}

/** The gap kept between the floating video window and the voice controls. */
export const DOCK_GAP_PX = 12;

/**
 * Where the floating voice pill and panel go so they never sit on the floating
 * video window (nothing may be in front of the player). With no window in the
 * way, nothing is overridden and the normal position applies.
 * - Window at the bottom: the voice controls move up above it.
 * - Window at the top: they stay at the bottom and the open panel gets shorter.
 */
export function floatingVoiceStyle(edge: DockEdge | null, normalBottom = "10.9rem"): { bottom?: string; maxHeight?: string } {
  if (!edge) return {};
  const gap = Math.max(0, Math.round(edge.px)) + DOCK_GAP_PX;
  if (edge.side === "bottom") return { bottom: `${gap}px`, maxHeight: `calc(100dvh - ${gap}px - 4.5rem)` };
  return { maxHeight: `calc(100dvh - ${normalBottom} - ${gap}px)` };
}
