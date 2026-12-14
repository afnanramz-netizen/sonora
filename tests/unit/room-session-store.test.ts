import { describe, expect, it, vi } from "vitest";

import { RoomSessionStore, type PublishedSession, type RoomLiveView, type RoomSessionEntry, type RoomVideoView } from "@/features/room-session/store";
import { IDLE_SCREEN, type ScreenController } from "@/features/screen/screen-controller";
import type { VoiceController } from "@/features/voice/voice-controller";
import type { RoomSnapshot } from "@/lib/rooms/types";

function snapshot(roomId: string, name: string): RoomSnapshot {
  return { room: { id: roomId, name }, viewer: { id: "me", role: "member" } } as unknown as RoomSnapshot;
}

function entry(roomId: string, name = `Room ${roomId}`): RoomSessionEntry {
  return { roomId, initial: snapshot(roomId, name), live: null, viewerId: "me" };
}

function fakeVoice(phase: "idle" | "joining" | "active" | "leaving" = "idle") {
  const state = { phase };
  const controller = {
    getSnapshot: () => ({ voice: { phase: state.phase }, peek: null, availability: "ok" }),
  } as unknown as VoiceController;
  return { controller, state };
}

function fakeScreen(options: { presenting?: boolean; watching?: boolean } = {}) {
  const screen = {
    ...IDLE_SCREEN,
    presenter: { ...IDLE_SCREEN.presenter, phase: options.presenting ? ("sharing" as const) : ("idle" as const) },
    viewer: { ...IDLE_SCREEN.viewer, wanted: options.watching ?? false },
  };
  return { getSnapshot: () => ({ screen, availability: "ok" as const }) } as unknown as ScreenController;
}

function fakeVideo(hasVideo: boolean) {
  const close = vi.fn();
  const video = { state: { hasVideo } as RoomVideoView["state"], actions: { close } as unknown as RoomVideoView["actions"] } satisfies RoomVideoView;
  return { video, close };
}

function view(roomId: string, name: string, refetch = vi.fn(async () => true)): RoomLiveView {
  return {
    snapshot: snapshot(roomId, name),
    status: "live",
    removed: false,
    onlineIds: new Set(),
    refetch,
    applyPlayback: () => {},
    clock: { ready: true, serverNow: Date.now },
  };
}

function published(roomId: string, options: { voice?: ReturnType<typeof fakeVoice>; video?: RoomVideoView | null; refetch?: () => Promise<boolean>; name?: string; screen?: ScreenController } = {}): PublishedSession {
  return {
    roomId,
    view: view(roomId, options.name ?? `Room ${roomId}`, options.refetch as never),
    video: options.video ?? null,
    voice: (options.voice ?? fakeVoice()).controller,
    screen: options.screen ?? fakeScreen(),
  };
}

describe("starting, returning to and switching rooms", () => {
  it("starts a session when a room page opens for the first time", () => {
    const store = new RoomSessionStore();
    expect(store.getEntry()).toBeNull();
    expect(store.enter(entry("a"))).toBe("start");
    expect(store.getEntry()?.roomId).toBe("a");
  });

  it("recognises coming back to the same room, keeps the session and re-reads the room", () => {
    const store = new RoomSessionStore();
    const refetch = vi.fn(async () => true);
    store.enter(entry("a"));
    store.publish(published("a", { refetch }));
    const before = store.getEntry();
    expect(store.enter(entry("a"))).toBe("same");
    expect(store.getEntry()).toBe(before); // not replaced, so nothing restarts
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("switches to the other room: one room at a time", () => {
    const store = new RoomSessionStore();
    store.enter(entry("a"));
    store.publish(published("a"));
    expect(store.enter(entry("b"))).toBe("switch");
    expect(store.getEntry()?.roomId).toBe("b");
    expect(store.getPublished()).toBeNull(); // the old room's data is gone at once
  });

  it("says so when a room that was in use is replaced", () => {
    const store = new RoomSessionStore();
    const notify = vi.fn();
    store.setNotifier(notify);
    const voice = fakeVoice("active");
    store.enter(entry("a", "Late night"));
    store.publish(published("a", { voice, name: "Late night" }));
    store.enter(entry("b", "Morning"));
    expect(notify).toHaveBeenCalledTimes(1);
    const [title, description] = notify.mock.calls[0] as [string, string];
    expect(title).toContain("Morning");
    expect(description).toContain("Late night");
  });

  it("says nothing when the room that is replaced was only being looked at", () => {
    const store = new RoomSessionStore();
    const notify = vi.fn();
    store.setNotifier(notify);
    store.enter(entry("a"));
    store.publish(published("a"));
    store.enter(entry("b"));
    expect(notify).not.toHaveBeenCalled();
  });
});

describe("ending the session", () => {
  it("forgets the room completely", () => {
    const store = new RoomSessionStore();
    store.enter(entry("a"));
    store.publish(published("a"));
    store.end();
    expect(store.getEntry()).toBeNull();
    expect(store.getPublished()).toBeNull();
  });

  it("is harmless when there is nothing to end, and does not tell anyone", () => {
    const store = new RoomSessionStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.end();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("what the shell publishes", () => {
  it("ignores data for a room that has since been replaced", () => {
    const store = new RoomSessionStore();
    store.enter(entry("a"));
    store.enter(entry("b"));
    store.publish(published("a")); // a late report from the room that was just replaced
    expect(store.getPublished()).toBeNull();
    store.publish(published("b"));
    expect(store.getPublished()?.roomId).toBe("b");
  });

  it("never clears a newer room's data when an older room finishes shutting down", () => {
    const store = new RoomSessionStore();
    store.enter(entry("a"));
    store.enter(entry("b"));
    store.publish(published("b"));
    store.unpublish("a"); // the old room's shell part unmounts after the new one has published
    expect(store.getPublished()?.roomId).toBe("b");
  });

  it("clears its own room's data", () => {
    const store = new RoomSessionStore();
    store.enter(entry("a"));
    store.publish(published("a"));
    store.unpublish("a");
    expect(store.getPublished()).toBeNull();
  });

  it("tells listeners when something changes, and stops when they unsubscribe", () => {
    const store = new RoomSessionStore();
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    store.enter(entry("a"));
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    store.end();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("the video box in the page", () => {
  it("remembers the box the page hands over, and forgets it when the page takes it back", () => {
    const store = new RoomSessionStore();
    const box = { id: "box" } as unknown as HTMLElement;
    store.registerSlot(box);
    expect(store.getSlot()).toBe(box);
    store.registerSlot(null);
    expect(store.getSlot()).toBeNull();
  });

  it("does not make a fuss when the same box is handed over again", () => {
    const store = new RoomSessionStore();
    const listener = vi.fn();
    const box = {} as HTMLElement;
    store.registerSlot(box);
    store.subscribe(listener);
    store.registerSlot(box);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("whether the person would lose something", () => {
  it("is false with nothing running", () => {
    const store = new RoomSessionStore();
    expect(store.inUse()).toBe(false);
    store.enter(entry("a"));
    store.publish(published("a"));
    expect(store.inUse()).toBe(false);
  });

  it("is true while in voice, and false again after leaving", () => {
    const store = new RoomSessionStore();
    const voice = fakeVoice("active");
    store.enter(entry("a"));
    store.publish(published("a", { voice }));
    expect(store.inUse()).toBe(true);
    voice.state.phase = "idle";
    expect(store.inUse()).toBe(false);
  });

  it("is true while a video is loaded", () => {
    const store = new RoomSessionStore();
    store.enter(entry("a"));
    store.publish(published("a", { video: fakeVideo(true).video }));
    expect(store.inUse()).toBe(true);
  });
});

describe("closing the video when something else starts to play", () => {
  it("closes a loaded video and tells the person why", () => {
    const store = new RoomSessionStore();
    const notify = vi.fn();
    store.setNotifier(notify);
    const { video, close } = fakeVideo(true);
    store.enter(entry("a"));
    store.publish(published("a", { video }));
    expect(store.stopVideo("Only one thing plays at a time.")).toBe(true);
    expect(close).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith("Room video stopped", "Only one thing plays at a time.");
  });

  it("does nothing, and says nothing, when there is no video", () => {
    const store = new RoomSessionStore();
    const notify = vi.fn();
    store.setNotifier(notify);
    const { video, close } = fakeVideo(false);
    store.enter(entry("a"));
    store.publish(published("a", { video }));
    expect(store.stopVideo("x")).toBe(false);
    expect(close).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("does nothing in a room without a video player, or with no room at all", () => {
    const store = new RoomSessionStore();
    expect(store.stopVideo("x")).toBe(false);
    store.enter(entry("a"));
    store.publish(published("a", { video: null }));
    expect(store.stopVideo("x")).toBe(false);
  });

  it("leaves voice alone: a conversation is not a sound source", () => {
    const store = new RoomSessionStore();
    const voice = fakeVoice("active");
    const { video } = fakeVideo(true);
    store.enter(entry("a"));
    store.publish(published("a", { voice, video }));
    store.stopVideo("x");
    expect(voice.state.phase).toBe("active");
  });
});

describe("screen sharing in the session", () => {
  it("counts presenting, or having pressed Watch, as something the person would lose", () => {
    const store = new RoomSessionStore();
    store.enter(entry("a"));
    store.publish(published("a", { screen: fakeScreen({ presenting: true }) }));
    expect(store.inUse()).toBe(true);
    const watcher = new RoomSessionStore();
    watcher.enter(entry("a"));
    watcher.publish(published("a", { screen: fakeScreen({ watching: true }) }));
    expect(watcher.inUse()).toBe(true);
  });

  it("does not count a room where nobody is sharing", () => {
    const store = new RoomSessionStore();
    store.enter(entry("a"));
    store.publish(published("a", { screen: fakeScreen() }));
    expect(store.inUse()).toBe(false);
  });

  it("says so when a room with a share running is replaced", () => {
    const store = new RoomSessionStore();
    const notify = vi.fn();
    store.setNotifier(notify);
    store.enter(entry("a", "Late night"));
    store.publish(published("a", { screen: fakeScreen({ presenting: true }), name: "Late night" }));
    store.enter(entry("b", "Morning"));
    expect(notify).toHaveBeenCalledTimes(1);
  });
});

describe("what covers the page", () => {
  it("starts with nothing covering it", () => {
    expect(new RoomSessionStore().getCover()).toEqual({ theatre: false, fullscreen: false });
  });

  it("remembers each cover separately and tells listeners once per change", () => {
    const store = new RoomSessionStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.setCover({ theatre: true });
    expect(store.getCover()).toEqual({ theatre: true, fullscreen: false });
    store.setCover({ fullscreen: true });
    expect(store.getCover()).toEqual({ theatre: true, fullscreen: true });
    store.setCover({ theatre: true }); // no change
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("is cleared when the session ends or its data goes away, so a video is never left suspended", () => {
    const store = new RoomSessionStore();
    store.enter(entry("a"));
    store.publish(published("a"));
    store.setCover({ fullscreen: true, theatre: true });
    store.unpublish("a");
    expect(store.getCover()).toEqual({ theatre: false, fullscreen: false });
    store.setCover({ fullscreen: true });
    store.end();
    expect(store.getCover()).toEqual({ theatre: false, fullscreen: false });
  });
});
