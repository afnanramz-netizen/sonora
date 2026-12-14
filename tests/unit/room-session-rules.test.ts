import { describe, expect, it } from "vitest";

import {
  DOCK_GAP_PX,
  SLOT_ENTER_RATIO,
  SLOT_LEAVE_RATIO,
  boxOverSlot,
  chooseVideoMode,
  decideEnter,
  dockSide,
  floatingVoiceStyle,
  floatingVoiceVisible,
  isRoomPage,
  isUsableBox,
  nextSlotInView,
  sameBox,
  sessionInUse,
} from "@/lib/rooms/session-rules";

describe("which place the video is drawn in", () => {
  it("sits in the page while the page's video box is on screen, whether or not there is a video yet", () => {
    expect(chooseVideoMode({ slotInView: true, hasVideo: true })).toBe("inline");
    expect(chooseVideoMode({ slotInView: true, hasVideo: false })).toBe("inline");
  });

  it("floats once the box is off screen, but only if there is a video to show", () => {
    expect(chooseVideoMode({ slotInView: false, hasVideo: true })).toBe("floating");
    expect(chooseVideoMode({ slotInView: false, hasVideo: false })).toBe("hidden");
  });

  it("never lets a loaded video disappear: every case with a video is inline or floating", () => {
    for (const slotInView of [true, false]) {
      expect(chooseVideoMode({ slotInView, hasVideo: true })).not.toBe("hidden");
    }
  });
});

describe("the on-screen test for the page's video box", () => {
  it("goes in at 60 percent and stays in until it drops below 50", () => {
    expect(SLOT_ENTER_RATIO).toBeGreaterThan(SLOT_LEAVE_RATIO);
    expect(nextSlotInView(false, 0.59)).toBe(false);
    expect(nextSlotInView(false, 0.6)).toBe(true);
    expect(nextSlotInView(true, 0.5)).toBe(true);
    expect(nextSlotInView(true, 0.49)).toBe(false);
  });

  it("does not flicker when the box hovers between the two marks", () => {
    let inView = false;
    const states: boolean[] = [];
    for (const ratio of [0.55, 0.58, 0.55, 0.52]) {
      inView = nextSlotInView(inView, ratio);
      states.push(inView);
    }
    expect(states).toEqual([false, false, false, false]); // never got in
    inView = true;
    const staying: boolean[] = [];
    for (const ratio of [0.55, 0.52, 0.58, 0.55]) {
      inView = nextSlotInView(inView, ratio);
      staying.push(inView);
    }
    expect(staying).toEqual([true, true, true, true]); // got in, stays in
  });

  it("is never inline with less than half the box showing", () => {
    for (const previous of [true, false]) {
      for (const ratio of [0, 0.1, 0.3, 0.49]) expect(nextSlotInView(previous, ratio)).toBe(false);
    }
  });
});

describe("where the floating video window goes", () => {
  it("is at the bottom normally", () => {
    expect(dockSide({ floatingVoiceOpen: false, compactScreen: true })).toBe("bottom");
    expect(dockSide({ floatingVoiceOpen: false, compactScreen: false })).toBe("bottom");
  });

  it("moves to the top when the voice panel is open on a small screen, so nothing covers it", () => {
    expect(dockSide({ floatingVoiceOpen: true, compactScreen: true })).toBe("top");
  });

  it("stays at the bottom on a wide screen, where the voice panel is on the other side", () => {
    expect(dockSide({ floatingVoiceOpen: true, compactScreen: false })).toBe("bottom");
  });
});

describe("laying the video exactly over the page's box", () => {
  it("measures from the element it is positioned against", () => {
    const box = boxOverSlot({ left: 120, top: 540, width: 600, height: 337.5 }, { left: 100, top: 40 });
    expect(box).toEqual({ left: 20, top: 500, width: 600, height: 338 });
  });

  it("works with the page scrolled (negative offsets)", () => {
    const box = boxOverSlot({ left: 16, top: -300, width: 343, height: 200 }, { left: 0, top: -1000 });
    expect(box).toEqual({ left: 16, top: 700, width: 343, height: 200 });
  });

  it("gives the same answer however far the page has scrolled, which is what stops the video wobbling", () => {
    const at = (scroll: number) => boxOverSlot({ left: 16, top: 900 - scroll, width: 343, height: 200 }, { left: 0, top: -scroll });
    expect(at(0)).toEqual(at(250));
    expect(at(250)).toEqual(at(731));
  });

  it("treats a half-pixel wobble as no movement", () => {
    const a = boxOverSlot({ left: 16.2, top: 100.4, width: 343.3, height: 200.1 }, { left: 0, top: 0 });
    const b = boxOverSlot({ left: 15.9, top: 99.8, width: 342.9, height: 199.6 }, { left: 0, top: 0 });
    expect(sameBox(a, b)).toBe(true);
  });

  it("notices a real move", () => {
    const a = { left: 0, top: 0, width: 300, height: 200 };
    expect(sameBox(a, { ...a, top: 1 })).toBe(false);
    expect(sameBox(a, { ...a, width: 301 })).toBe(false);
    expect(sameBox(a, null)).toBe(false);
    expect(sameBox(null, null)).toBe(true);
  });

  it("calls a box with no size unusable (a page Next.js is keeping out of sight)", () => {
    expect(isUsableBox({ left: 0, top: 0, width: 0, height: 0 })).toBe(false);
    expect(isUsableBox({ left: 0, top: 0, width: 300, height: 0 })).toBe(false);
    expect(isUsableBox({ left: 0, top: 0, width: 300, height: 168 })).toBe(true);
  });
});

describe("what opening a room page does to the session", () => {
  it("starts one when there is none", () => {
    expect(decideEnter(null, "room-a")).toBe("start");
  });

  it("recognises coming back to the same room", () => {
    expect(decideEnter("room-a", "room-a")).toBe("same");
  });

  it("switches when another room is open: one room at a time", () => {
    expect(decideEnter("room-a", "room-b")).toBe("switch");
  });
});

describe("whether the session has anything the person would lose", () => {
  it("counts being in voice, or on the way in", () => {
    for (const voicePhase of ["joining", "active"] as const) {
      expect(sessionInUse({ voicePhase, hasVideo: false })).toBe(true);
    }
  });

  it("does not count a voice session the person has already pressed Leave on", () => {
    expect(sessionInUse({ voicePhase: "leaving", hasVideo: false })).toBe(false);
  });

  it("counts a loaded video", () => {
    expect(sessionInUse({ voicePhase: "idle", hasVideo: true })).toBe(true);
  });

  it("counts a screen share that is running or being watched", () => {
    expect(sessionInUse({ voicePhase: "idle", hasVideo: false, screenActive: true })).toBe(true);
    expect(sessionInUse({ voicePhase: "idle", hasVideo: false, screenActive: false })).toBe(false);
  });

  it("does not count a room that is only being looked at", () => {
    expect(sessionInUse({ voicePhase: "idle", hasVideo: false })).toBe(false);
  });
});

describe("when the floating voice controls show", () => {
  it("shows them on other pages while in voice", () => {
    expect(floatingVoiceVisible({ onRoomPage: false, voicePhase: "active" })).toBe(true);
    expect(floatingVoiceVisible({ onRoomPage: false, voicePhase: "joining" })).toBe(true);
  });

  it("never floats them over the room's own page, which has voice built in", () => {
    for (const voicePhase of ["idle", "joining", "active", "leaving"] as const) {
      expect(floatingVoiceVisible({ onRoomPage: true, voicePhase })).toBe(false);
    }
  });

  it("puts nothing over other pages when the person is not in voice", () => {
    expect(floatingVoiceVisible({ onRoomPage: false, voicePhase: "idle" })).toBe(false);
  });
});

describe("recognising the room's own page", () => {
  it("matches the room's address, with or without a trailing slash", () => {
    expect(isRoomPage("/rooms/abc", "abc")).toBe(true);
    expect(isRoomPage("/rooms/abc/", "abc")).toBe(true);
  });

  it("does not match other rooms, the list, or sub-pages", () => {
    expect(isRoomPage("/rooms/abcd", "abc")).toBe(false);
    expect(isRoomPage("/rooms", "abc")).toBe(false);
    expect(isRoomPage("/friends", "abc")).toBe(false);
    expect(isRoomPage("/rooms/abc/extra", "abc")).toBe(false);
  });
});

describe("keeping the floating voice controls off the floating video window", () => {
  it("changes nothing when there is no window in the way", () => {
    expect(floatingVoiceStyle(null)).toEqual({});
  });

  it("lifts the controls above a window at the bottom, with a gap", () => {
    const style = floatingVoiceStyle({ side: "bottom", px: 500 });
    expect(style.bottom).toBe(`${500 + DOCK_GAP_PX}px`);
    expect(style.maxHeight).toContain(`${500 + DOCK_GAP_PX}px`);
  });

  it("leaves the controls at the bottom for a window at the top, and shortens the open panel to fit under it", () => {
    const style = floatingVoiceStyle({ side: "top", px: 260 });
    expect(style.bottom).toBeUndefined();
    expect(style.maxHeight).toBe(`calc(100dvh - 10.9rem - ${260 + DOCK_GAP_PX}px)`);
  });

  it("never uses a negative distance", () => {
    expect(floatingVoiceStyle({ side: "bottom", px: -40 }).bottom).toBe(`${DOCK_GAP_PX}px`);
  });
});
