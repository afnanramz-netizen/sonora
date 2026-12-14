import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IDLE_SCREEN, ScreenController, type ScreenControllerOverrides } from "@/features/screen/screen-controller";
import type { ScreenEngineDeps } from "@/features/screen/engine/types";

import { FakeScreenBackend, FakeScreenServer, P, ScreenFakeNetwork, V1, createFakeScreenCapture, uuidSource } from "./screen-fakes";

const ROOM = "11111111-1111-4111-8111-111111111111";
const CONFIG = { supabaseUrl: "https://project.example.co", publishableKey: "sb_publishable_test" };

let server: FakeScreenServer;
let network: ScreenFakeNetwork;

beforeEach(() => {
  vi.useFakeTimers();
  server = new FakeScreenServer();
  network = new ScreenFakeNetwork();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The few browser parts the controller touches, as stand-ins (Node has none of them). */
function supportedBrowser(options: { canShare?: boolean } = {}) {
  const target = { addEventListener() {}, removeEventListener() {} };
  vi.stubGlobal("RTCPeerConnection", class {});
  vi.stubGlobal("navigator", { mediaDevices: options.canShare === false ? {} : { getDisplayMedia: async () => ({}) } });
  vi.stubGlobal("window", { ...target, isSecureContext: true });
  vi.stubGlobal("document", { ...target, visibilityState: "visible" });
}

function setup(userId = P, options: { config?: typeof CONFIG | null } = {}) {
  const capture = createFakeScreenCapture();
  const backend = new FakeScreenBackend(server, userId);
  const deps: Partial<ScreenEngineDeps> = {
    backend,
    getIceServers: async () => ({ iceServers: [], relayAvailable: false }),
    createPeerConnection: network.factoryFor(userId),
    getDisplayMedia: capture.getDisplayMedia,
    capture: { supported: true },
    newId: uuidSource("5"),
  };
  const overrides: ScreenControllerOverrides = { deps };
  const controller = new ScreenController(options.config === undefined ? CONFIG : options.config, ROOM, userId, overrides);
  return { controller, backend, capture };
}

async function flush() {
  for (let i = 0; i < 8; i++) await vi.advanceTimersByTimeAsync(0);
}

describe("starting up", () => {
  it("is idle and listening for nothing until the room session activates it", async () => {
    supportedBrowser();
    const { controller, backend } = setup();
    await flush();
    expect(controller.getSnapshot().screen).toBe(IDLE_SCREEN);
    expect(backend.connectCalls).toBe(0);
  });

  it("starts listening for shares when activated, and captures nothing", async () => {
    supportedBrowser();
    const { controller, backend, capture } = setup();
    controller.activate();
    await flush();
    expect(backend.connectCalls).toBe(1);
    expect(controller.getSnapshot().screen.ready).toBe(true);
    expect(controller.getSnapshot().availability).toBe("ok");
    expect(capture.requests).toHaveLength(0);
  });

  it("activates once however often it is asked", async () => {
    supportedBrowser();
    const { controller, backend } = setup();
    controller.activate();
    controller.activate();
    controller.activate();
    await flush();
    expect(backend.connectCalls).toBe(1);
  });

  it("does nothing when there is no sign-in configuration (no accounts)", async () => {
    supportedBrowser();
    const { controller, backend } = setup(P, { config: null });
    controller.activate();
    await flush();
    expect(controller.getSnapshot().availability).toBe("no_accounts");
    expect(backend.connectCalls).toBe(0);
  });

  it("says so, and does nothing, in a browser without peer connections", async () => {
    vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} });
    vi.stubGlobal("RTCPeerConnection", undefined);
    const { controller, backend } = setup();
    controller.activate();
    await flush();
    expect(controller.getSnapshot().availability).toBe("unsupported");
    expect(backend.connectCalls).toBe(0);
  });

  it("gives the server-side render a quiet, idle picture", () => {
    const { controller } = setup();
    expect(controller.getServerSnapshot().screen).toBe(IDLE_SCREEN);
  });
});

describe("presenting and watching through the controller", () => {
  it("shares, and shows a viewer who is also running a controller", async () => {
    supportedBrowser();
    const presenter = setup(P);
    const viewer = setup(V1);
    presenter.controller.activate();
    viewer.controller.activate();
    await flush();
    await presenter.controller.startSharing();
    await flush();
    expect(presenter.controller.getSnapshot().screen.presenter.phase).toBe("sharing");
    expect(viewer.controller.getSnapshot().screen.share?.userId).toBe(P);
    viewer.controller.watch();
    await flush();
    await vi.advanceTimersByTimeAsync(250);
    network.settle();
    await flush();
    expect(viewer.controller.getSnapshot().screen.viewer.phase).toBe("connected");
    expect(presenter.controller.getSnapshot().screen.presenter.viewers).toHaveLength(1);
  });

  it("ignores a request to share before it has been activated", async () => {
    supportedBrowser();
    const { controller, capture } = setup();
    await controller.startSharing();
    expect(capture.requests).toHaveLength(0);
  });

  it("tells listeners whenever something changes, and stops when they unsubscribe", async () => {
    supportedBrowser();
    const { controller } = setup();
    const listener = vi.fn();
    const stop = controller.subscribe(listener);
    controller.activate();
    await flush();
    expect(listener).toHaveBeenCalled();
    const calls = listener.mock.calls.length;
    stop();
    controller.watch();
    await flush();
    expect(listener.mock.calls.length).toBe(calls);
  });

  it("passes the page showing or hiding on to the engine", async () => {
    supportedBrowser();
    const presenter = setup(P);
    const viewer = setup(V1);
    presenter.controller.activate();
    viewer.controller.activate();
    await flush();
    await presenter.controller.startSharing();
    await flush();
    viewer.controller.watch();
    await flush();
    viewer.controller.setPageVisible(false);
    expect(viewer.controller.getSnapshot().screen.viewer.phase).toBe("idle");
    expect(viewer.controller.getSnapshot().screen.viewer.wanted).toBe(true);
  });
});

describe("a server that gains screen sharing after the page opened", () => {
  it("answers Check again by looking once more and starting to work", async () => {
    supportedBrowser();
    const { controller, backend } = setup();
    backend.failConnect = { code: "PGRST202", message: "Could not find the function public.get_screen_share" };
    controller.activate();
    await flush();
    expect(controller.getSnapshot().screen.notSetUp).toBe(true);
    backend.failConnect = null; // the database update has now been run
    await vi.advanceTimersByTimeAsync(6_000);
    await controller.recheck();
    await flush();
    expect(controller.getSnapshot().screen.notSetUp).toBe(false);
    expect(controller.getSnapshot().screen.ready).toBe(true);
  });

  it("is harmless to ask before anything has started", async () => {
    supportedBrowser();
    const { controller } = setup();
    await expect(controller.recheck()).resolves.toBeUndefined();
  });
});

describe("going away", () => {
  it("stops a share in progress, releases the screen and closes the channels", async () => {
    supportedBrowser();
    const { controller, backend, capture } = setup();
    controller.activate();
    await flush();
    await controller.startSharing();
    await flush();
    controller.dispose();
    await flush();
    expect(capture.tracks[0]!.stopped).toBe(true);
    expect(server.share).toBeNull();
    expect(backend.closed).toBe(true);
  });

  it("is harmless to dispose twice, or before anything started", async () => {
    supportedBrowser();
    const { controller } = setup();
    controller.dispose();
    controller.dispose();
    expect(controller.getSnapshot().screen).toBe(IDLE_SCREEN);
  });

  it("comes back to life when started again after being stopped (React runs effects twice in development)", async () => {
    supportedBrowser();
    const { controller, backend } = setup();
    controller.activate();
    controller.dispose();
    controller.activate();
    await flush();
    expect(controller.getSnapshot().screen.ready).toBe(true);
    expect(backend.connectCalls).toBe(2); // the first engine was thrown away; a fresh one connected
  });

  it("keeps its listeners across a stop and start, so the page that reads it still hears", async () => {
    supportedBrowser();
    const { controller } = setup();
    const listener = vi.fn();
    controller.subscribe(listener);
    controller.activate();
    controller.dispose();
    controller.activate();
    await flush();
    expect(listener).toHaveBeenCalled();
    expect(controller.getSnapshot().screen.ready).toBe(true);
  });

  it("forgets everything it knew when stopped, so a stale share is never shown", async () => {
    supportedBrowser();
    const presenter = setup(P);
    const viewer = setup(V1);
    presenter.controller.activate();
    viewer.controller.activate();
    await flush();
    await presenter.controller.startSharing();
    await flush();
    expect(viewer.controller.getSnapshot().screen.share).not.toBeNull();
    viewer.controller.dispose();
    expect(viewer.controller.getSnapshot().screen).toBe(IDLE_SCREEN);
  });
});
