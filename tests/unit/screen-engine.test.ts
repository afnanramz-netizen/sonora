import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ScreenEngine } from "@/features/screen/engine/screen-engine";
import type { ScreenEngineDeps } from "@/features/screen/engine/types";
import { viewerBitrate } from "@/lib/screen/bitrate";
import { SCREEN_HEARTBEAT_MS, SCREEN_MAX_VIEWERS } from "@/lib/screen/constants";
import { type IncomingScreenSignal } from "@/lib/screen/signals";

import {
  FakeScreenBackend,
  FakeScreenServer,
  FakeVideoTrack,
  MOD,
  P,
  ScreenFakeNetwork,
  V1,
  V2,
  V3,
  V4,
  V5,
  V6,
  V7,
  createFakeScreenCapture,
  uuidSource,
  type FakeScreenCapture,
} from "./screen-fakes";

let server: FakeScreenServer;
let network: ScreenFakeNetwork;

beforeEach(() => {
  vi.useFakeTimers();
  server = new FakeScreenServer();
  network = new ScreenFakeNetwork();
});
afterEach(() => {
  vi.useRealTimers();
});

interface Person {
  readonly engine: ScreenEngine;
  readonly backend: FakeScreenBackend;
  readonly capture: FakeScreenCapture;
  fireOnline(): void;
  firePageHide(): void;
  /** The tab came back into view. */
  fireVisible(): void;
  /** How many "tab came back" listeners are still registered. */
  visibleListeners(): number;
}

function person(userId: string, options: { supported?: boolean; capture?: FakeScreenCapture } = {}): Person {
  const capture = options.capture ?? createFakeScreenCapture();
  const backend = new FakeScreenBackend(server, userId);
  const online = new Set<() => void>();
  const hide = new Set<() => void>();
  const visible = new Set<() => void>();
  const deps: ScreenEngineDeps = {
    userId,
    backend,
    getIceServers: async () => ({ iceServers: [], relayAvailable: false }),
    createPeerConnection: network.factoryFor(userId),
    getDisplayMedia: capture.getDisplayMedia,
    capture:
      options.supported === false
        ? { supported: false, reason: "no_api", message: { title: "This browser cannot share its screen", hint: "Phones can watch." } }
        : { supported: true },
    newId: uuidSource(userId.slice(-2).replace(/[^0-9a-f]/gi, "1").padEnd(1, "1").slice(0, 1)),
    onOnline: (listener) => {
      online.add(listener);
      return () => online.delete(listener);
    },
    onPageHide: (listener) => {
      hide.add(listener);
      return () => hide.delete(listener);
    },
    onVisible: (listener) => {
      visible.add(listener);
      return () => visible.delete(listener);
    },
  };
  return {
    engine: new ScreenEngine(deps),
    backend,
    capture,
    fireOnline: () => online.forEach((listener) => listener()),
    firePageHide: () => hide.forEach((listener) => listener()),
    fireVisible: () => visible.forEach((listener) => listener()),
    visibleListeners: () => visible.size,
  };
}

/** Lets promises and zero-delay timers run until things go quiet. */
async function flush(ms = 0) {
  for (let i = 0; i < 8; i++) await vi.advanceTimersByTimeAsync(ms);
}
/** Moves the clock forward by exactly `ms` (once), then lets everything that became due finish. */
async function advance(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
  await flush();
}
/** Brings every pair of finished connections up, and lets the result be noticed. */
async function settle() {
  await flush(250); // candidates are sent in batches
  network.settle();
  await flush();
}

async function started(userId = P) {
  const presenter = person(userId);
  await presenter.engine.activate();
  await presenter.engine.startSharing();
  await flush();
  return presenter;
}
async function watching(userId: string) {
  const viewer = person(userId, { supported: false }); // viewers need no capture: phones watch
  await viewer.engine.activate();
  viewer.engine.watch();
  await flush();
  return viewer;
}

describe("nothing happens by itself", () => {
  it("captures nothing and shares nothing until Share is pressed", async () => {
    const presenter = person(P);
    await presenter.engine.activate();
    await advance(60_000);
    expect(presenter.capture.requests).toHaveLength(0);
    expect(presenter.engine.getSnapshot().presenter.phase).toBe("idle");
    expect(presenter.backend.startCalls).toHaveLength(0);
  });

  it("opens the live channels once, however often it is activated", async () => {
    const presenter = person(P);
    await Promise.all([presenter.engine.activate(), presenter.engine.activate()]);
    await presenter.engine.activate();
    expect(presenter.backend.connectCalls).toBe(1);
    expect(presenter.engine.getSnapshot().ready).toBe(true);
  });

  it("does not connect to anyone until a viewer presses Watch", async () => {
    await started();
    const viewer = person(V1);
    await viewer.engine.activate();
    await advance(60_000);
    expect(network.all).toHaveLength(0);
    expect(server.signalsOfKind("watch")).toHaveLength(0);
    expect(viewer.engine.getSnapshot().share?.userId).toBe(P); // it knows someone is sharing, but is not receiving
    expect(viewer.engine.getSnapshot().viewer.phase).toBe("idle");
  });
});

describe("starting to share", () => {
  it("asks the browser's picker for the screen at once, then tells the database", async () => {
    const presenter = person(P);
    await presenter.engine.activate();
    const hold = presenter.capture.hold();
    const pending = presenter.engine.startSharing();
    // The picker is asked in the same moment as the click, before any await.
    expect(presenter.capture.requests).toHaveLength(1);
    await flush();
    expect(presenter.engine.getSnapshot().presenter.phase).toBe("starting");
    expect(presenter.backend.startCalls).toHaveLength(0); // the database waits for the person to pick
    hold.release();
    await pending;
    expect(presenter.engine.getSnapshot().presenter.phase).toBe("sharing");
    expect(presenter.backend.startCalls).toHaveLength(1);
  });

  it("asks for video only, never audio, and leaves the SONORA tab out", async () => {
    const presenter = await started();
    const options = presenter.capture.requests[0] as unknown as Record<string, unknown>;
    expect(options.audio).toBe(false);
    expect(options.selfBrowserSurface).toBe("exclude");
    expect(options.systemAudio).toBe("exclude");
    expect((options.video as { frameRate: { max: number }; width: { max: number } }).frameRate.max).toBe(30);
    expect((options.video as { width: { max: number } }).width.max).toBe(1920);
  });

  it("marks the picture as text-first and reports what the browser says is being shared", async () => {
    const capture = createFakeScreenCapture();
    capture.surface = "browser";
    const presenter = person(P, { capture });
    await presenter.engine.activate();
    await presenter.engine.startSharing();
    await flush();
    expect(capture.tracks[0]!.contentHint).toBe("detail");
    expect(presenter.engine.getSnapshot().presenter.surface).toBe("browser");
    expect(server.share?.surface).toBe("browser");
  });

  it("shows the share to the presenter and to everyone else", async () => {
    const presenter = await started();
    const viewer = person(V1);
    await viewer.engine.activate();
    expect(presenter.engine.getSnapshot().share).toMatchObject({ userId: P, isMe: true });
    expect(viewer.engine.getSnapshot().share).toMatchObject({ userId: P, isMe: false });
  });

  it("ignores a second press while it is starting or running", async () => {
    const presenter = await started();
    await presenter.engine.startSharing();
    await presenter.engine.startSharing();
    expect(presenter.capture.requests).toHaveLength(1);
    expect(presenter.backend.startCalls).toHaveLength(1);
  });

  it("says nothing when the person closes the picker, and leaves nothing running", async () => {
    const presenter = person(P);
    await presenter.engine.activate();
    presenter.capture.failWith("NotAllowedError", "Permission denied");
    await presenter.engine.startSharing();
    await advance(30_000);
    const snap = presenter.engine.getSnapshot();
    expect(snap.problem).toBeNull();
    expect(snap.presenter.phase).toBe("idle");
    expect(presenter.backend.startCalls).toHaveLength(0);
    expect(presenter.backend.heartbeatCalls).toBe(0);
  });

  it("explains an operating-system block", async () => {
    const presenter = person(P);
    await presenter.engine.activate();
    presenter.capture.failWith("NotAllowedError", "Permission denied by system");
    await presenter.engine.startSharing();
    expect(presenter.engine.getSnapshot().problem?.title).toMatch(/computer is blocking/i);
    expect(presenter.engine.getSnapshot().problem?.hint).toMatch(/Screen Recording/);
  });

  it("explains other capture failures and returns to idle", async () => {
    const presenter = person(P);
    await presenter.engine.activate();
    presenter.capture.failWith("NotReadableError");
    await presenter.engine.startSharing();
    expect(presenter.engine.getSnapshot().problem?.title).toMatch(/could not capture/i);
    expect(presenter.engine.getSnapshot().presenter.phase).toBe("idle");
  });

  it("does not open the picker on a browser that cannot share (a phone)", async () => {
    const phone = person(V1, { supported: false });
    await phone.engine.activate();
    await phone.engine.startSharing();
    expect(phone.capture.requests).toHaveLength(0);
    expect(phone.engine.getSnapshot().problem?.title).toMatch(/cannot share its screen/i);
  });

  it("does not open the picker when someone else is already sharing", async () => {
    await started(P);
    const other = person(V1);
    await other.engine.activate();
    await other.engine.startSharing();
    expect(other.capture.requests).toHaveLength(0);
    expect(other.engine.getSnapshot().problem?.kind).toBe("someone_presenting");
  });

  it("lets the database win a race: the screen that was picked is let go", async () => {
    const other = person(V1);
    await other.engine.activate(); // knows nobody is sharing
    server.start(P, "11111111-0000-4000-8000-000000000001", "monitor"); // P gets in first, unseen by V1's engine
    await other.engine.startSharing();
    await flush();
    expect(other.capture.requests).toHaveLength(1);
    expect(other.capture.tracks[0]!.stopped).toBe(true); // the picked screen is released at once
    expect(other.engine.getSnapshot().problem?.kind).toBe("someone_presenting");
    expect(other.engine.getSnapshot().presenter.phase).toBe("idle");
  });

  it("releases the picked screen if the database could not be told", async () => {
    const presenter = person(P);
    await presenter.engine.activate();
    presenter.backend.failStart = new TypeError("Failed to fetch");
    await presenter.engine.startSharing();
    expect(presenter.capture.tracks[0]!.stopped).toBe(true);
    expect(presenter.engine.getSnapshot().problem?.kind).toBe("network");
    expect(presenter.engine.getSnapshot().presenter.phase).toBe("idle");
  });

  it("refuses without opening the picker when the database part is missing", async () => {
    const presenter = person(P);
    presenter.backend.failConnect = { code: "PGRST202", message: "Could not find the function public.get_screen_share" };
    await presenter.engine.activate();
    expect(presenter.engine.getSnapshot().notSetUp).toBe(true);
    expect(presenter.engine.getSnapshot().ready).toBe(false);
    await presenter.engine.startSharing();
    expect(presenter.capture.requests).toHaveLength(0);
    expect(presenter.engine.getSnapshot().problem?.title).toMatch(/not available yet/i);
  });

  it("lets go of a screen picked just as the page goes away", async () => {
    const presenter = person(P);
    await presenter.engine.activate();
    const hold = presenter.capture.hold();
    const pending = presenter.engine.startSharing();
    presenter.engine.dispose();
    hold.release();
    await pending;
    expect(presenter.capture.tracks[0]!.stopped).toBe(true);
    expect(presenter.backend.startCalls).toHaveLength(0);
  });
});

describe("keeping the share alive", () => {
  it("beats every few seconds while sharing", async () => {
    const presenter = await started();
    await advance(SCREEN_HEARTBEAT_MS * 4);
    expect(presenter.backend.heartbeatCalls).toBe(4);
  });

  it("stops beating once it has stopped", async () => {
    const presenter = await started();
    await presenter.engine.stopSharing();
    const before = presenter.backend.heartbeatCalls;
    await advance(SCREEN_HEARTBEAT_MS * 4);
    expect(presenter.backend.heartbeatCalls).toBe(before);
  });

  it("stops by itself, and says why, when the database no longer has this share", async () => {
    const presenter = await started();
    server.share = null; // dropped quietly (stale), nobody announced it
    await advance(SCREEN_HEARTBEAT_MS + 100);
    const snap = presenter.engine.getSnapshot();
    expect(snap.presenter.phase).toBe("idle");
    expect(snap.notice).toMatch(/ended/i);
    expect(presenter.capture.tracks[0]!.stopped).toBe(true);
    expect(presenter.backend.stopCalls).toHaveLength(0); // nothing left to tell the database
  });

  it("survives a moment offline: a failed beat is simply tried again", async () => {
    const presenter = await started();
    const real = presenter.backend.heartbeat.bind(presenter.backend);
    let failures = 2;
    presenter.backend.heartbeat = async (session: string) => {
      if (failures-- > 0) throw new TypeError("Failed to fetch");
      return real(session);
    };
    await advance(SCREEN_HEARTBEAT_MS * 5);
    expect(presenter.engine.getSnapshot().presenter.phase).toBe("sharing");
  });
});

describe("stopping", () => {
  it("stops everything on the presenter's own Stop button", async () => {
    const presenter = await started();
    const viewer = await watching(V1);
    await settle();
    await presenter.engine.stopSharing();
    await flush();
    expect(presenter.capture.tracks[0]!.stopped).toBe(true);
    expect(presenter.backend.stopCalls).toHaveLength(1);
    expect(server.share).toBeNull();
    expect(presenter.engine.getSnapshot().presenter.phase).toBe("idle");
    expect(presenter.engine.getSnapshot().presenter.viewers).toEqual([]);
    expect(network.screenOf(P)).toHaveLength(0); // every connection closed
    expect(server.signalsOfKind("hangup", P)).toHaveLength(1); // the viewer was told
    expect(viewer.engine.getSnapshot().viewer.phase).toBe("ended");
  });

  it("stops everything when the browser's own Stop sharing is pressed", async () => {
    const presenter = await started();
    await watching(V1);
    await settle();
    presenter.capture.tracks[0]!.browserStop();
    await flush();
    expect(presenter.engine.getSnapshot().presenter.phase).toBe("idle");
    expect(presenter.engine.getSnapshot().notice).toBe("Screen sharing stopped.");
    expect(presenter.capture.tracks[0]!.stopped).toBe(true);
    expect(server.share).toBeNull();
    expect(network.screenOf(P)).toHaveLength(0);
  });

  it("takes its listener off the track when it stops", async () => {
    const presenter = await started();
    const track = presenter.capture.tracks[0]!;
    expect(track.listenerCount("ended")).toBe(1);
    await presenter.engine.stopSharing();
    expect(track.listenerCount("ended")).toBe(0);
  });

  it("is harmless to stop twice, or when nothing is shared", async () => {
    const presenter = await started();
    await presenter.engine.stopSharing();
    await presenter.engine.stopSharing();
    expect(presenter.backend.stopCalls).toHaveLength(1);
    const idle = person(V1);
    await idle.engine.activate();
    await idle.engine.stopSharing();
    expect(idle.backend.stopCalls).toHaveLength(0);
  });

  it("ends the share in the database when the page is closing", async () => {
    const presenter = await started();
    presenter.firePageHide();
    expect(presenter.backend.unloadCalls).toHaveLength(1);
    expect(server.share).toBeNull();
  });

  it("stops everything when the engine is disposed", async () => {
    const presenter = await started();
    await watching(V1);
    await settle();
    presenter.engine.dispose();
    await flush();
    expect(presenter.capture.tracks[0]!.stopped).toBe(true);
    expect(server.share).toBeNull();
    expect(presenter.backend.closed).toBe(true);
    expect(network.screenOf(P)).toHaveLength(0);
  });
});

describe("watching", () => {
  it("shows the live screen once the viewer presses Watch", async () => {
    const presenter = await started();
    const viewer = await watching(V1);
    expect(viewer.engine.getSnapshot().viewer.phase).toBe("connecting");
    await settle();
    const snap = viewer.engine.getSnapshot();
    expect(snap.viewer.phase).toBe("connected");
    expect(snap.viewer.stream).not.toBeNull();
    expect(presenter.engine.getSnapshot().presenter.viewers).toEqual([{ userId: V1, status: "connected" }]);
  });

  it("puts only the captured screen on the connection, never anything else", async () => {
    const presenter = await started();
    await watching(V1);
    await settle();
    const pc = network.screenOf(P)[0]!;
    expect(pc.senders).toHaveLength(1);
    expect(pc.senders[0]!.track).toBe(presenter.capture.tracks[0]);
    expect(pc.transceivers.filter((t) => t.receiver.track.kind === "audio" && t.sender.track)).toHaveLength(0); // no microphone, no audio
  });

  it("asks for sharp text over smooth motion, within the quality budget", async () => {
    await started();
    await watching(V1);
    await settle();
    const sender = network.screenOf(P)[0]!.senders[0]!;
    expect(sender.parameters.degradationPreference).toBe("maintain-resolution");
    expect(sender.parameters.encodings[0]!.maxBitrate).toBe(viewerBitrate(1));
    expect(sender.parameters.encodings[0]!.maxFramerate).toBe(30);
  });

  it("makes the picture lighter for each viewer as more watch, and sharper again as they leave", async () => {
    await started();
    const v1 = await watching(V1);
    const v2 = await watching(V2);
    const v3 = await watching(V3);
    await settle();
    for (const pc of network.screenOf(P)) expect(pc.senders[0]!.parameters.encodings[0]!.maxBitrate, "three watching").toBe(viewerBitrate(3));
    v3.engine.unwatch();
    await flush();
    const left = network.screenOf(P);
    expect(left).toHaveLength(2);
    for (const pc of left) expect(pc.senders[0]!.parameters.encodings[0]!.maxBitrate, "two watching").toBe(viewerBitrate(2));
    void v1;
    void v2;
  });

  it("serves up to six viewers and tells the seventh the presenter is full", async () => {
    const presenter = await started();
    const viewers = [];
    for (const id of [V1, V2, V3, V4, V5, V6]) viewers.push(await watching(id));
    await settle();
    expect(presenter.engine.getSnapshot().presenter.viewers).toHaveLength(SCREEN_MAX_VIEWERS);
    const seventh = await watching(V7);
    await flush();
    const snap = seventh.engine.getSnapshot();
    expect(snap.viewer.phase).toBe("failed");
    expect(snap.problem?.title).toMatch(/full/i);
    expect(presenter.engine.getSnapshot().presenter.viewers).toHaveLength(SCREEN_MAX_VIEWERS);
    // the seventh does not hammer the presenter with retries
    await advance(60_000);
    expect(server.signalsOfKind("watch", V7)).toHaveLength(1);
  });

  it("frees a place when a viewer stops watching", async () => {
    const presenter = await started();
    const first = await watching(V1);
    await settle();
    first.engine.unwatch();
    await flush();
    expect(presenter.engine.getSnapshot().presenter.viewers).toEqual([]);
    expect(first.engine.getSnapshot().viewer.phase).toBe("idle");
    expect(first.engine.getSnapshot().viewer.stream).toBeNull();
    expect(server.signalsOfKind("unwatch", V1)).toHaveLength(1);
  });

  it("does not let the presenter watch their own share", async () => {
    const presenter = await started();
    presenter.engine.watch();
    await flush();
    expect(network.all).toHaveLength(0); // not even an attempt was made (open or closed)
    expect(server.signalsOfKind("watch")).toHaveLength(0);
    expect(presenter.engine.getSnapshot().viewer.phase).toBe("idle");
  });

  it("waits quietly when someone presses Watch before a share exists", async () => {
    const viewer = person(V1);
    await viewer.engine.activate();
    viewer.engine.watch();
    await advance(10_000);
    expect(server.signalsOfKind("watch")).toHaveLength(0);
    expect(viewer.engine.getSnapshot().viewer.phase).toBe("idle");
    // when a share then starts, the wish to watch is honoured
    await started(P);
    await settle();
    expect(viewer.engine.getSnapshot().viewer.phase).toBe("connected");
  });
});

describe("a share ending", () => {
  it("tells a viewer the presenter stopped, and who", async () => {
    const presenter = await started();
    const viewer = await watching(V1);
    await settle();
    await presenter.engine.stopSharing();
    await flush();
    const snap = viewer.engine.getSnapshot();
    expect(snap.viewer.phase).toBe("ended");
    expect(snap.viewer.endedUserId).toBe(P);
    expect(snap.viewer.stream).toBeNull();
    expect(snap.viewer.wanted).toBe(false);
    expect(snap.share).toBeNull();
  });

  it("tells a viewer when the presenter simply vanished (the database dropped the share)", async () => {
    await started();
    const viewer = await watching(V1);
    await settle();
    server.drop();
    await flush();
    expect(viewer.engine.getSnapshot().viewer.phase).toBe("ended");
    expect(viewer.engine.getSnapshot().viewer.endedUserId).toBe(P);
  });

  it("does not reconnect a viewer to a new share by itself: Watch is pressed again", async () => {
    const first = await started(P);
    const viewer = await watching(V1);
    await settle();
    await first.engine.stopSharing();
    await flush();
    const next = person(V2);
    await next.engine.activate();
    await next.engine.startSharing();
    await flush();
    expect(viewer.engine.getSnapshot().viewer.phase).toBe("ended");
    expect(network.screenOf(V1).filter((pc) => !pc.closed)).toHaveLength(0);
  });

  it("lets a new presenter start as soon as the first has stopped, and the old presenter watch them", async () => {
    const first = await started(P);
    await watching(V1);
    await settle();
    await first.engine.stopSharing();
    await flush();
    const next = person(V1);
    // (V1 is a second engine for the same person here: the first was a viewer)
    await next.engine.activate();
    await next.engine.startSharing();
    await flush();
    expect(server.share?.userId).toBe(V1);
    first.engine.watch();
    await flush();
    await settle();
    expect(first.engine.getSnapshot().viewer.phase).toBe("connected");
    expect(first.engine.getSnapshot().share?.userId).toBe(V1);
  });

  it("lets a moderator end someone's share, and tells the presenter", async () => {
    const presenter = await started();
    const moderator = person(MOD);
    await moderator.engine.activate();
    await moderator.engine.endSharing();
    await flush();
    expect(server.share).toBeNull();
    const snap = presenter.engine.getSnapshot();
    expect(snap.presenter.phase).toBe("idle");
    expect(snap.notice).toMatch(/ended/i);
    expect(presenter.capture.tracks[0]!.stopped).toBe(true);
  });

  it("keeps a share running when an ordinary member tries to end it", async () => {
    await started();
    const member = person(V1);
    await member.engine.activate();
    await member.engine.endSharing();
    await flush();
    expect(server.share?.userId).toBe(P);
    expect(member.engine.getSnapshot().problem?.title).toBe("Only the host or a moderator can end someone else's share.");
  });

  it("stops a presenter whose share was taken over by their other tab", async () => {
    const presenter = await started();
    server.start(P, "99999999-0000-4000-8000-000000000001", "window"); // the same person's other tab starts: it takes over
    await flush();
    expect(presenter.engine.getSnapshot().presenter.phase).toBe("idle");
    expect(presenter.capture.tracks[0]!.stopped).toBe(true);
  });
});

describe("recovering", () => {
  it("rebuilds a failed connection after a second, with a fresh connection attempt", async () => {
    await started();
    const viewer = await watching(V1);
    await settle();
    const firstLink = (server.signalsOfKind("watch", V1)[0]!.data as { link: string }).link;
    network.screenOf(V1)[0]!.setState("failed");
    await flush();
    expect(viewer.engine.getSnapshot().viewer.phase).toBe("reconnecting");
    expect(viewer.engine.getSnapshot().viewer.attempts).toBe(1);
    await advance(1_100);
    const watches = server.signalsOfKind("watch", V1);
    expect(watches).toHaveLength(2);
    expect((watches[1]!.data as { link: string }).link).not.toBe(firstLink);
    await settle();
    expect(viewer.engine.getSnapshot().viewer.phase).toBe("connected");
    expect(viewer.engine.getSnapshot().viewer.attempts).toBe(0);
    expect(network.screenOf(P)).toHaveLength(1); // the presenter replaced the old connection, not added one
  });

  it("gives up honestly after the tries are used up, and starts again when asked", async () => {
    await started();
    const viewer = await watching(V1);
    const delays = [1_000, 2_000, 4_000, 8_000, 15_000];
    for (const delay of delays) {
      network.screenOf(V1).at(-1)!.setState("failed");
      await flush();
      await advance(delay + 100);
    }
    network.screenOf(V1).at(-1)!.setState("failed");
    await flush();
    const snap = viewer.engine.getSnapshot();
    expect(snap.viewer.phase).toBe("failed");
    expect(snap.problem?.kind).toBe("viewer");
    const watchesBefore = server.signalsOfKind("watch", V1).length;
    await advance(120_000);
    expect(server.signalsOfKind("watch", V1)).toHaveLength(watchesBefore); // no endless retrying

    viewer.engine.retryWatching();
    await flush();
    await settle();
    expect(viewer.engine.getSnapshot().viewer.phase).toBe("connected");
    expect(viewer.engine.getSnapshot().problem).toBeNull();
  });

  it("shows a reconnecting state when the connection drops for a moment, then recovers", async () => {
    await started();
    const viewer = await watching(V1);
    await settle();
    network.screenOf(V1)[0]!.setState("disconnected");
    await flush();
    expect(viewer.engine.getSnapshot().viewer.phase).toBe("reconnecting");
    network.screenOf(V1)[0]!.setState("connected");
    await flush();
    expect(viewer.engine.getSnapshot().viewer.phase).toBe("connected");
  });

  it("has the presenter ask for fresh network paths when a connection stays down", async () => {
    await started();
    await watching(V1);
    await settle();
    const pc = network.screenOf(P)[0]!;
    pc.setState("disconnected");
    await advance(4_100);
    expect(pc.restarted).toBe(1);
    expect(pc.restartOffers).toHaveLength(1);
  });

  it("lets go of a presenter connection that failed, and drops the viewer from the list", async () => {
    const presenter = await started();
    await watching(V1);
    await settle();
    network.screenOf(P)[0]!.setState("failed");
    await flush();
    expect(presenter.engine.getSnapshot().presenter.viewers.filter((viewer) => viewer.status === "failed")).toHaveLength(0);
    expect(network.screenOf(P).filter((pc) => !pc.closed)).toHaveLength(0);
  });

  it("makes a viewer who comes back online retry at once instead of waiting out the delay", async () => {
    await started();
    const viewer = await watching(V1);
    await settle();
    network.screenOf(V1)[0]!.setState("failed");
    await flush();
    expect(server.signalsOfKind("watch", V1)).toHaveLength(1);
    viewer.fireOnline();
    await flush();
    expect(server.signalsOfKind("watch", V1).length).toBeGreaterThanOrEqual(2);
  });

  it("pauses watching when the room page is not showing, and resumes when it is", async () => {
    await started();
    const viewer = await watching(V1);
    await settle();
    viewer.engine.setPageVisible(false);
    await flush();
    expect(network.screenOf(V1).filter((pc) => !pc.closed)).toHaveLength(0);
    expect(server.signalsOfKind("unwatch", V1)).toHaveLength(1);
    expect(viewer.engine.getSnapshot().viewer.wanted).toBe(true); // the wish is remembered
    expect(viewer.engine.getSnapshot().viewer.phase).toBe("idle"); // the screen does not claim to be live...
    expect(viewer.engine.getSnapshot().viewer.stream).toBeNull(); // ...nor show a frozen picture
    viewer.engine.setPageVisible(true);
    await flush();
    await settle();
    expect(viewer.engine.getSnapshot().viewer.phase).toBe("connected");
  });
});

describe("messages that must not be believed", () => {
  it("ignores a message about an older share", async () => {
    const presenter = await started();
    await watching(V1);
    await settle();
    const before = network.all.length;
    const stale: IncomingScreenSignal = { from: V1, presenterSession: "99999999-0000-4000-8000-000000000009", kind: "watch", data: { link: "abcdef0123456789" } };
    server.inject(P, stale);
    await flush();
    expect(network.all.length).toBe(before);
    expect(presenter.engine.getSnapshot().presenter.viewers).toHaveLength(1);
  });

  it("ignores an answer or candidates from someone who has no connection", async () => {
    const presenter = await started();
    const session = server.share!.sessionId;
    server.inject(P, { from: V3, presenterSession: session, kind: "answer", data: { link: "abcdef0123456789", type: "answer", sdp: "v=0" } });
    server.inject(P, { from: V3, presenterSession: session, kind: "candidates", data: [{ link: "abcdef0123456789", candidate: "candidate:1" }] });
    server.inject(P, { from: V3, presenterSession: session, kind: "unwatch", data: { link: "abcdef0123456789" } });
    await flush();
    expect(presenter.engine.getSnapshot().presenter.viewers).toEqual([]);
    expect(presenter.engine.getSnapshot().presenter.phase).toBe("sharing");
  });

  it("ignores an offer sent to the presenter", async () => {
    const presenter = await started();
    server.inject(P, { from: V1, presenterSession: server.share!.sessionId, kind: "offer", data: { link: "abcdef0123456789", type: "offer", sdp: "v=0" } });
    await flush();
    expect(network.all).toHaveLength(0);
    expect(presenter.engine.getSnapshot().presenter.phase).toBe("sharing");
  });

  it("does not let an unconnected stranger's hangup close a viewer's connection", async () => {
    await started();
    const viewer = await watching(V1);
    await settle();
    server.inject(V1, { from: V3, presenterSession: server.share!.sessionId, kind: "hangup", data: { link: "abcdef0123456789" } });
    await flush();
    expect(viewer.engine.getSnapshot().viewer.phase).toBe("connected");
  });

  it("does not let a hangup from the presenter about an older connection attempt end the current one", async () => {
    await started();
    const viewer = await watching(V1);
    await settle();
    server.inject(V1, { from: P, presenterSession: server.share!.sessionId, kind: "hangup", data: { link: "oldattempt000000" } });
    await flush();
    expect(viewer.engine.getSnapshot().viewer.phase).toBe("connected");
  });

  it("does not let a late stop-watching about an older attempt close the viewer's current connection", async () => {
    const presenter = await started();
    const viewer = await watching(V1);
    await settle();
    // the same viewer, but an old attempt's id: it must not tear down the connection that is working now
    server.inject(P, { from: V1, presenterSession: server.share!.sessionId, kind: "unwatch", data: { link: "oldattempt000000" } });
    server.inject(P, { from: V1, presenterSession: server.share!.sessionId, kind: "hangup", data: { link: "oldattempt000000" } });
    await flush();
    expect(presenter.engine.getSnapshot().presenter.viewers).toEqual([{ userId: V1, status: "connected" }]);
    expect(viewer.engine.getSnapshot().viewer.phase).toBe("connected");
  });

  it("keeps the presenter's real viewers when a forged watch repeats someone's link", async () => {
    const presenter = await started();
    await watching(V1);
    await settle();
    const link = (server.signalsOfKind("watch", V1)[0]!.data as { link: string }).link;
    // V2 copies V1's link id. The sender is stamped by the database, so this is a different viewer entirely.
    server.inject(P, { from: V2, presenterSession: server.share!.sessionId, kind: "unwatch", data: { link } });
    await flush();
    expect(presenter.engine.getSnapshot().presenter.viewers.map((viewer) => viewer.userId)).toEqual([V1]);
  });
});

describe("coexisting with voice and music", () => {
  it("never asks for a microphone or touches audio: it has no way to", async () => {
    const presenter = await started();
    await watching(V1);
    await settle();
    // The engine's dependencies contain no microphone, audio output or voice backend at all; and
    // everything it ever sent to the network was a screen track.
    const tracks = network.screenOf(P).flatMap((pc) => pc.senders.map((sender) => sender.track));
    expect(tracks.length).toBeGreaterThan(0);
    for (const track of tracks) expect(track).toBeInstanceOf(FakeVideoTrack);
    expect(presenter.capture.requests.every((request) => (request as unknown as { audio: boolean }).audio === false)).toBe(true);
  });

  it("works for a viewer who is not in voice at all", async () => {
    await started();
    const viewer = await watching(V1); // this engine has no voice anything
    await settle();
    expect(viewer.engine.getSnapshot().viewer.phase).toBe("connected");
  });
});

describe("a server that gains screen sharing while the page is already open", () => {
  const missing = { code: "PGRST202", message: "Could not find the function public.get_screen_share(p_room_id) in the schema cache" };

  async function pageOpenedTooEarly(userId = P) {
    const page = person(userId);
    page.backend.failConnect = missing; // the database update has not been run yet
    await page.engine.activate();
    await flush();
    return page;
  }
  const migrationRun = (page: Person) => {
    page.backend.failConnect = null;
  };

  it("says 'not available' quietly, leaves no connection open, and does not keep asking by itself", async () => {
    const page = await pageOpenedTooEarly();
    expect(page.engine.getSnapshot().notSetUp).toBe(true);
    expect(page.engine.getSnapshot().problem).toBeNull();
    expect(page.backend.closed).toBe(true);
    expect(page.backend.connectCalls).toBe(1);
    await advance(600_000); // ten minutes: no timer asks again
    expect(page.backend.connectCalls).toBe(1);
  });

  it("looks again when the tab comes back into view, and starts working once the server has it", async () => {
    const page = await pageOpenedTooEarly();
    migrationRun(page);
    await advance(6_000);
    page.fireVisible();
    await flush();
    const snap = page.engine.getSnapshot();
    expect(snap.notSetUp).toBe(false);
    expect(snap.ready).toBe(true);
    expect(snap.problem).toBeNull();
    expect(page.backend.connectCalls).toBe(2);
    expect(page.backend.closed).toBe(false);
  });

  it("then really works: it can share, and others can see it", async () => {
    const page = await pageOpenedTooEarly();
    migrationRun(page);
    await advance(6_000);
    await page.engine.recheck();
    await page.engine.startSharing();
    await flush();
    expect(page.engine.getSnapshot().presenter.phase).toBe("sharing");
    expect(server.share?.userId).toBe(P);
  });

  it("looks again when the network returns", async () => {
    const page = await pageOpenedTooEarly();
    migrationRun(page);
    await advance(6_000);
    page.fireOnline();
    await flush();
    expect(page.engine.getSnapshot().ready).toBe(true);
  });

  it("stays quiet when the server still does not have it: nothing new is shown", async () => {
    const page = await pageOpenedTooEarly();
    await advance(6_000);
    page.fireVisible();
    await flush();
    const snap = page.engine.getSnapshot();
    expect(page.backend.connectCalls).toBe(2); // it did look
    expect(snap.notSetUp).toBe(true);
    expect(snap.problem).toBeNull();
    expect(page.backend.closed).toBe(true); // and left nothing open again
  });

  it("looks at most once every few seconds, however often it is nudged", async () => {
    const page = await pageOpenedTooEarly();
    page.fireVisible(); // too soon after the first look
    await flush();
    expect(page.backend.connectCalls).toBe(1);
    await advance(6_000);
    page.fireVisible();
    page.fireVisible();
    page.fireOnline();
    await flush();
    expect(page.backend.connectCalls).toBe(2);
  });

  it("stops watching once it works: later nudges do not ask again", async () => {
    const page = await pageOpenedTooEarly();
    migrationRun(page);
    await advance(6_000);
    page.fireVisible();
    await flush();
    expect(page.visibleListeners()).toBe(0);
    const calls = page.backend.connectCalls;
    await advance(60_000);
    page.fireVisible();
    await flush();
    expect(page.backend.connectCalls).toBe(calls);
  });

  it("answers the Check again button the same way", async () => {
    const page = await pageOpenedTooEarly();
    migrationRun(page);
    await advance(6_000);
    await page.engine.recheck();
    expect(page.engine.getSnapshot().ready).toBe(true);
  });

  it("does nothing when the server already has it", async () => {
    const page = person(P);
    await page.engine.activate();
    await flush();
    await advance(60_000);
    await page.engine.recheck();
    expect(page.backend.connectCalls).toBe(1);
    expect(page.visibleListeners()).toBe(0); // it never needed to watch
  });

  it("still refuses to open the picker while the server has nothing, and allows it afterwards", async () => {
    const page = await pageOpenedTooEarly();
    await page.engine.startSharing();
    expect(page.capture.requests).toHaveLength(0);
    migrationRun(page);
    await advance(6_000);
    await page.engine.recheck();
    await page.engine.startSharing();
    expect(page.capture.requests).toHaveLength(1);
  });

  it("does not treat any other failure as 'try again later'", async () => {
    const page = person(P);
    page.backend.failConnect = new TypeError("Failed to fetch");
    await page.engine.activate();
    await flush();
    expect(page.engine.getSnapshot().notSetUp).toBe(false);
    expect(page.engine.getSnapshot().problem?.kind).toBe("network");
    expect(page.visibleListeners()).toBe(0);
  });

  it("lets go of its watchers when it is disposed", async () => {
    const page = await pageOpenedTooEarly();
    expect(page.visibleListeners()).toBe(1);
    page.engine.dispose();
    expect(page.visibleListeners()).toBe(0);
  });
});

