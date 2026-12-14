import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LevelMonitor } from "@/features/voice/engine/levels";
import type { VoiceEngineDeps } from "@/features/voice/engine/types";
import { VoiceController, type VoiceControllerOverrides } from "@/features/voice/voice-controller";

import { A, B, FakeAudioOutput, FakeBackend, FakeNetwork, FakeVoiceServer, createFakeMicrophone } from "./voice-fakes";

const ROOM = "11111111-1111-4111-8111-111111111111";
const CONFIG = { supabaseUrl: "https://project.example.co", publishableKey: "sb_publishable_test" };

/** A Web Audio context that does nothing, so the real LevelMonitor can be used in Node. */
const quietContext = () =>
  ({
    state: "running",
    resume: async () => {},
    close: async () => {},
    createMediaStreamSource: () => ({ connect() {}, disconnect() {} }),
    createAnalyser: () => ({ fftSize: 0, smoothingTimeConstant: 0, connect() {}, disconnect() {}, getByteTimeDomainData: (out: Uint8Array) => out.fill(128) }),
  }) as unknown as AudioContext;

let server: FakeVoiceServer;
let network: FakeNetwork;

beforeEach(() => {
  vi.useFakeTimers();
  server = new FakeVoiceServer();
  network = new FakeNetwork();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup(options: { peek?: VoiceControllerOverrides["peek"]; config?: typeof CONFIG | null } = {}) {
  const mic = createFakeMicrophone();
  const audio = new FakeAudioOutput();
  const backend = new FakeBackend(server, A);
  const deps: Partial<VoiceEngineDeps> = {
    backend,
    getIceServers: async () => ({ iceServers: [], relayAvailable: false }),
    createPeerConnection: network.factoryFor(A),
    getUserMedia: mic.getUserMedia,
    enumerateDevices: async () => [],
    audioOutput: audio,
  };
  const controller = new VoiceController(options.config === undefined ? CONFIG : options.config, ROOM, A, {
    deps,
    levels: new LevelMonitor(quietContext),
    peek: options.peek ?? (async () => server.list()),
  });
  return { controller, mic, audio, backend };
}

/** The few browser parts the controller touches, as stand-ins (Node has none of them). */
const supportedBrowser = () => {
  const target = { addEventListener() {}, removeEventListener() {} };
  vi.stubGlobal("RTCPeerConnection", class {});
  vi.stubGlobal("navigator", { mediaDevices: { ...target } });
  vi.stubGlobal("window", { ...target, isSecureContext: true });
  vi.stubGlobal("document", { hidden: false });
};

describe("availability", () => {
  it("is hidden when accounts are not set up, and cannot join", async () => {
    const { controller } = setup({ config: null });
    expect(controller.getSnapshot().availability).toBe("no_accounts");
    expect(await controller.join()).toBe(false);
  });

  it("says so when the browser cannot do voice, and starts nothing", async () => {
    const { controller, mic } = setup(); // Node has no RTCPeerConnection
    controller.activate();
    expect(controller.getSnapshot().availability).toBe("unsupported");
    expect(await controller.join()).toBe(false);
    expect(mic.requests).toHaveLength(0);
    controller.startPeeking();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is available in a browser that can do voice", () => {
    supportedBrowser();
    const { controller } = setup();
    controller.activate();
    expect(controller.getSnapshot().availability).toBe("ok");
  });
});

describe("nothing starts until Join", () => {
  it("makes no microphone request, audio context, connection or channel by itself", async () => {
    supportedBrowser();
    const { controller, mic, backend } = setup();
    controller.activate();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(mic.requests).toHaveLength(0);
    expect(backend.connectCalls).toBe(0);
    expect(network.all).toHaveLength(0);
    expect(controller.getSnapshot().voice.phase).toBe("idle");
    controller.dispose();
  });
});

describe("joining and leaving through the controller", () => {
  it("joins, publishes the state, and leaves cleanly", async () => {
    supportedBrowser();
    const { controller, mic, backend } = setup();
    controller.activate();
    let updates = 0;
    controller.subscribe(() => (updates += 1));
    expect(await controller.join()).toBe(true);
    expect(controller.getSnapshot().voice).toMatchObject({ phase: "active", mic: { state: "on" } });
    expect(updates).toBeGreaterThan(0);
    await controller.leave();
    expect(controller.getSnapshot().voice.phase).toBe("idle");
    expect(mic.tracks.every((t) => t.stopped)).toBe(true);
    expect(backend.closed).toBe(true);
    expect(server.sessions.size).toBe(0);
    controller.dispose();
  });

  it("when the page goes away, leaves voice, stops the microphone and leaves no timers", async () => {
    supportedBrowser();
    const { controller, mic } = setup();
    controller.activate();
    controller.startPeeking();
    await controller.join();
    const other = new FakeBackend(server, B);
    await other.connect({ onSignal() {}, onParticipantsChanged() {}, onReconnected() {} });
    await other.join("22222222-2222-4222-8222-222222222222", { muted: false, listenOnly: false });
    await vi.advanceTimersByTimeAsync(1_000);
    controller.dispose();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mic.tracks.every((t) => t.stopped)).toBe(true);
    expect(network.all.every((pc) => pc.closed)).toBe(true);
    expect(server.sessions.has(A)).toBe(false);
    expect(controller.getSnapshot().voice.phase).toBe("idle");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("can be used again after the page comes back (Next.js shows a page it had hidden)", async () => {
    supportedBrowser();
    const { controller } = setup();
    controller.activate();
    await controller.join();
    controller.dispose();
    controller.activate();
    expect(await controller.join()).toBe(true);
    controller.dispose();
  });

  it("does not let a hidden-page leftover keep the microphone: join then dispose before the prompt answers", async () => {
    supportedBrowser();
    const { controller, mic } = setup();
    controller.activate();
    const prompt = mic.hold();
    const joining = controller.join();
    await vi.advanceTimersByTimeAsync(10);
    controller.dispose();
    prompt.release();
    await joining;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(mic.tracks.every((t) => t.stopped)).toBe(true);
  });
});

describe("who is in voice, before joining", () => {
  it("reads the list, refreshes on request, and updates the snapshot", async () => {
    supportedBrowser();
    const peek = vi.fn(async () => server.list());
    const { controller } = setup({ peek });
    controller.activate();
    controller.startPeeking();
    await vi.advanceTimersByTimeAsync(10);
    expect(controller.getSnapshot().peek).toEqual([]);
    server.join(B, "22222222-2222-4222-8222-222222222222", { muted: false, listenOnly: false });
    controller.refreshPeek();
    await vi.advanceTimersByTimeAsync(10);
    expect(controller.getSnapshot().peek).toHaveLength(1);
    controller.dispose();
  });

  it("checks again every 20 seconds, but not while the page is hidden", async () => {
    supportedBrowser();
    const peek = vi.fn(async () => server.list());
    const { controller } = setup({ peek });
    controller.activate();
    controller.startPeeking();
    await vi.advanceTimersByTimeAsync(20_100);
    expect(peek).toHaveBeenCalledTimes(2);
    vi.stubGlobal("document", { hidden: true });
    await vi.advanceTimersByTimeAsync(40_000);
    expect(peek).toHaveBeenCalledTimes(2);
    controller.dispose();
  });

  it("stops asking for good once the server says voice is not set up (no repeated failing requests)", async () => {
    supportedBrowser();
    const peek = vi.fn(async () => {
      throw { code: "PGRST202", message: "Could not find the function public.list_voice_participants" };
    });
    const { controller } = setup({ peek });
    controller.activate();
    controller.startPeeking();
    await vi.advanceTimersByTimeAsync(100_000);
    expect(peek).toHaveBeenCalledTimes(1);
    controller.startPeeking(); // asking again changes nothing
    await vi.advanceTimersByTimeAsync(100_000);
    expect(peek).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().peek).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps asking after an ordinary failure such as being offline", async () => {
    supportedBrowser();
    let calls = 0;
    const peek = vi.fn(async () => {
      calls += 1;
      if (calls === 1) throw new Error("Failed to fetch");
      return server.list();
    });
    const { controller } = setup({ peek });
    controller.activate();
    controller.startPeeking();
    await vi.advanceTimersByTimeAsync(20_100);
    expect(peek).toHaveBeenCalledTimes(2);
    expect(controller.getSnapshot().peek).toEqual([]);
    controller.dispose();
  });

  it("stops peeking while you are in voice (the live list takes over)", async () => {
    supportedBrowser();
    const peek = vi.fn(async () => server.list());
    const { controller } = setup({ peek });
    controller.activate();
    controller.startPeeking();
    await vi.advanceTimersByTimeAsync(10);
    await controller.join();
    const before = peek.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(peek.mock.calls.length).toBe(before);
    controller.dispose();
  });
});
