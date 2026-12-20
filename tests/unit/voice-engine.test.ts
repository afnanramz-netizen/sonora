import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { VoiceEngine } from "@/features/voice/engine/voice-engine";

import { videoBitrateFor, videoCodecsToOffer } from "@/lib/voice/video";

import { A, B, C, D, FakeAudioOutput, FakeBackend, FakeLevels, FakeNetwork, FakeStream, FakeVoiceServer, createFakeMicrophone, type FakeTrack } from "./voice-fakes";

/**
 * The engine's real code, driven with fakes for the browser (microphone, peer
 * connections) and the server (the database functions). Proves the LOGIC:
 * who connects to whom, who offers, cleanup, reconnection, honest states.
 * It does not prove real browsers connect: see the loopback test in the report.
 */

let server: FakeVoiceServer;
let network: FakeNetwork;

beforeEach(() => {
  vi.useFakeTimers();
  server = new FakeVoiceServer();
  network = new FakeNetwork();
});
afterEach(() => {
  vi.useRealTimers();
});

function person(userId: string) {
  const mic = createFakeMicrophone();
  const backend = new FakeBackend(server, userId);
  const audio = new FakeAudioOutput();
  const levels = new FakeLevels();
  const hooks = { deviceChange: new Set<() => void>(), online: new Set<() => void>(), pageHide: new Set<() => void>() };
  const engine = new VoiceEngine({
    userId,
    backend,
    getIceServers: async () => ({ iceServers: [{ urls: ["stun:stun.example.com:3478"] }], relayAvailable: false }),
    createPeerConnection: network.factoryFor(userId),
    getUserMedia: mic.getUserMedia,
    enumerateDevices: async () =>
      [
        { kind: "audioinput", deviceId: "default-mic", label: "Built-in microphone" },
        { kind: "audioinput", deviceId: "usb-mic", label: "USB microphone" },
        { kind: "audiooutput", deviceId: "speakers", label: "Speakers" },
      ] as MediaDeviceInfo[],
    audioOutput: audio,
    levels,
    onDeviceChange: (listener) => (hooks.deviceChange.add(listener), () => hooks.deviceChange.delete(listener)),
    onOnline: (listener) => (hooks.online.add(listener), () => hooks.online.delete(listener)),
    onPageHide: (listener) => (hooks.pageHide.add(listener), () => hooks.pageHide.delete(listener)),
  });
  return { userId, engine, backend, mic, audio, levels, hooks, snap: () => engine.getSnapshot() };
}
type Person = ReturnType<typeof person>;

/** Let messages, timers and connection attempts run until things stop changing. */
async function converge(rounds = 8) {
  for (let round = 0; round < rounds; round += 1) {
    await vi.advanceTimersByTimeAsync(250);
    network.settle();
  }
  await vi.advanceTimersByTimeAsync(250);
}

async function joinAll(...people: Person[]) {
  for (const p of people) {
    expect(await p.engine.join()).toBe(true);
    await converge(3);
  }
  await converge();
}

const linkOf = (p: Person, otherId: string) => p.snap().participants.find((x) => x.userId === otherId)?.link;

describe("joining voice", () => {
  it("asks for the microphone only when joining, with speech settings, and never video", async () => {
    const a = person(A);
    expect(a.mic.requests).toHaveLength(0); // creating the engine touches nothing
    await a.engine.join();
    expect(a.mic.requests).toHaveLength(1);
    expect(a.mic.requests[0]).toMatchObject({ video: false, audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    expect(a.snap()).toMatchObject({ phase: "active", mic: { state: "on", muted: false }, listenOnly: false });
    expect(server.sessions.has(A)).toBe(true);
    expect(a.levels.watched.has(A)).toBe(true); // the microphone's real level is being measured
  });

  it("lists the devices that are microphones, with readable names", async () => {
    const a = person(A);
    await a.engine.join();
    expect(a.snap().mic.devices).toEqual([
      { id: "default-mic", label: "Built-in microphone" },
      { id: "usb-mic", label: "USB microphone" },
    ]);
  });

  it("shows only yourself and 'alone' when nobody else is there", async () => {
    const a = person(A);
    await a.engine.join();
    await converge();
    expect(a.snap().participants.map((p) => p.userId)).toEqual([A]);
    expect(a.snap().summary).toBe("alone");
  });

  it("connects two people, and only the one with the smaller id makes the offer", async () => {
    const a = person(A);
    const b = person(B);
    await joinAll(a, b);
    expect(linkOf(a, B)).toBe("connected");
    expect(linkOf(b, A)).toBe("connected");
    expect(a.snap().summary).toBe("connected");
    const offers = server.log.filter((s) => s.kind === "offer");
    expect(offers.map((s) => [s.from, s.to])).toEqual([[A, B]]);
    expect(server.log.filter((s) => s.kind === "answer").map((s) => [s.from, s.to])).toEqual([[B, A]]);
    expect(server.refused).toEqual([]); // every message the engine sent passed the real validator
  });

  it("plays each remote person's audio and measures their level", async () => {
    const a = person(A);
    const b = person(B);
    await joinAll(a, b);
    expect([...a.audio.attached.keys()]).toEqual([B]);
    expect([...b.audio.attached.keys()]).toEqual([A]);
    expect(a.levels.watched).toEqual(new Set([A, B]));
  });

  it("sends the microphone to the other side, and caps the bitrate", async () => {
    const a = person(A);
    const b = person(B);
    await joinAll(a, b);
    const aPc = network.of(A, B)[0]!;
    const bPc = network.of(B, A)[0]!;
    expect(aPc.transceivers[0]!.sender.track).toBe(a.mic.tracks[0]);
    expect(bPc.transceivers[0]!.sender.track).toBe(b.mic.tracks[0]); // the answerer sends too
    expect(bPc.transceivers[0]!.direction).toBe("sendrecv");
    expect(aPc.transceivers[0]!.sender.parameters.encodings[0]!.maxBitrate).toBe(32_000);
  });

  it("builds a full mesh for three people: one connection per pair, offers only from the smaller id", async () => {
    const a = person(A);
    const b = person(B);
    const c = person(C);
    await joinAll(a, b, c);
    for (const p of [a, b, c]) expect(p.snap().summary).toBe("connected");
    expect(network.of(A)).toHaveLength(2);
    expect(network.of(B)).toHaveLength(2);
    expect(network.of(C)).toHaveLength(2);
    const offers = server.log.filter((s) => s.kind === "offer").map((s) => `${s.from.slice(-1)}>${s.to.slice(-1)}`).sort();
    expect(offers).toEqual(["a>b", "a>c", "b>c"]);
    expect(server.refused).toEqual([]);
  });

  it("sends the connection details in small batches, never one message per candidate", async () => {
    const a = person(A);
    const b = person(B);
    await joinAll(a, b);
    const batches = server.log.filter((s) => s.kind === "candidates" && s.from === A);
    expect(batches).toHaveLength(1);
    expect((batches[0]!.data as unknown[]).length).toBe(2);
  });
});

describe("leaving voice", () => {
  it("stops the microphone, closes every connection, tells the others and leaves no timers behind", async () => {
    const a = person(A);
    const b = person(B);
    const c = person(C);
    await joinAll(a, b, c);
    const track = b.mic.tracks[0]!;
    const bPcs = network.of(B);
    await b.engine.leave();
    expect(track.stopped).toBe(true);
    expect(bPcs.every((pc) => pc.closed)).toBe(true);
    expect(b.snap()).toMatchObject({ phase: "idle", participants: [], sessionId: null });
    expect(b.backend.closed).toBe(true);
    expect(b.levels.watched.size).toBe(0);
    expect(server.sessions.has(B)).toBe(false);
    expect(server.log.filter((s) => s.kind === "hangup" && s.from === B).map((s) => s.to).sort()).toEqual([A, C]);
    await converge();
    // The others noticed and dropped B, and stay connected to each other.
    expect(a.snap().participants.map((p) => p.userId)).toEqual([A, C]);
    expect(network.of(A, B)).toHaveLength(0);
    expect(linkOf(a, C)).toBe("connected");
    expect(a.audio.attached.has(B)).toBe(false);
    expect(a.levels.watched.has(B)).toBe(false);
    // And nothing of B's keeps running.
    await b.engine.leave();
    expect(b.mic.tracks[0]!.stopped).toBe(true);
  });

  it("leaves nothing running once everyone has left", async () => {
    const a = person(A);
    const b = person(B);
    await joinAll(a, b);
    await a.engine.leave();
    await b.engine.leave();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(vi.getTimerCount()).toBe(0);
    expect(network.all.every((pc) => pc.closed)).toBe(true);
    expect(a.mic.tracks.concat(b.mic.tracks).every((t) => t.stopped)).toBe(true);
    expect(server.sessions.size).toBe(0);
  });

  it("is safe to call twice, or when never joined", async () => {
    const a = person(A);
    await a.engine.leave();
    await a.engine.join();
    await a.engine.leave();
    await a.engine.leave();
    expect(a.snap().phase).toBe("idle");
  });

  it("can join again after leaving, with a new session", async () => {
    const a = person(A);
    await a.engine.join();
    const first = a.snap().sessionId;
    await a.engine.leave();
    await a.engine.join();
    expect(a.snap().phase).toBe("active");
    expect(a.snap().sessionId).not.toBe(first);
    expect(a.mic.requests).toHaveLength(2);
  });

  it("stops the microphone if you leave while the permission prompt is still open", async () => {
    const a = person(A);
    const prompt = a.mic.hold();
    const joining = a.engine.join();
    await vi.advanceTimersByTimeAsync(10);
    await a.engine.leave(); // nothing joined yet: nothing to do
    prompt.release();
    expect(await joining).toBe(false);
    expect(a.mic.tracks.every((t) => t.stopped)).toBe(true);
    expect(server.sessions.size).toBe(0);
  });
});

describe("mute", () => {
  it("silences the microphone at once and tells the room; unmuting reverses it", async () => {
    const a = person(A);
    const b = person(B);
    await joinAll(a, b);
    await a.engine.setMuted(true);
    expect(a.mic.tracks[0]!.enabled).toBe(false);
    expect(a.snap().mic.muted).toBe(true);
    expect(server.sessions.get(A)!.muted).toBe(true);
    await converge();
    expect(b.snap().participants.find((p) => p.userId === A)!.muted).toBe(true);
    await a.engine.setMuted(false);
    expect(a.mic.tracks[0]!.enabled).toBe(true);
    await converge();
    expect(b.snap().participants.find((p) => p.userId === A)!.muted).toBe(false);
  });

  it("joins muted if asked to mute before the session exists, and keeps the track off", async () => {
    const a = person(A);
    await a.engine.join();
    await a.engine.setMuted(true);
    expect(a.mic.tracks[0]!.enabled).toBe(false);
  });
});

describe("microphone problems", () => {
  it.each([
    ["NotAllowedError", "denied"],
    ["NotFoundError", "unavailable"],
    ["NotReadableError", "busy"],
    ["InsecureContext", "insecure"],
  ])("does not join when the microphone fails with %s, and says what is wrong", async (name, state) => {
    const a = person(A);
    a.mic.failWith(name);
    expect(await a.engine.join()).toBe(false);
    expect(a.snap().phase).toBe("idle");
    expect(a.snap().mic.state).toBe(state);
    expect(a.snap().mic.message?.title.length).toBeGreaterThan(8);
    expect(server.sessions.size).toBe(0); // nothing pretends to be joined
    expect(a.backend.connectCalls).toBe(0);
  });

  it("lets you join to listen after a refusal, clearly marked as listening only", async () => {
    const a = person(A);
    const b = person(B);
    a.mic.failWith("NotAllowedError");
    await a.engine.join();
    expect(await a.engine.join({ listenOnly: true })).toBe(true);
    await b.engine.join();
    await converge();
    expect(a.snap()).toMatchObject({ phase: "active", listenOnly: true, mic: { state: "off" } });
    expect(b.snap().participants.find((p) => p.userId === A)!.listenOnly).toBe(true);
    expect(linkOf(a, B)).toBe("connected");
    expect(linkOf(b, A)).toBe("connected");
    // Listening only means no microphone is sent.
    expect(network.of(A, B)[0]!.transceivers[0]!.sender.track).toBeNull();
    expect(a.mic.requests).toHaveLength(1); // only the refused attempt; listening asked for nothing
  });

  it("adds the microphone later without reconnecting anyone", async () => {
    const a = person(A);
    const b = person(B);
    await a.engine.join({ listenOnly: true });
    await b.engine.join();
    await converge();
    const pcsBefore = network.all.length;
    expect(await a.engine.enableMic()).toBe(true);
    await converge();
    expect(network.all.length).toBe(pcsBefore); // no new connections
    expect(network.of(A, B)[0]!.transceivers[0]!.sender.track).toBe(a.mic.tracks[0]);
    expect(a.snap()).toMatchObject({ listenOnly: false, mic: { state: "on" } });
    expect(server.sessions.get(A)!.listenOnly).toBe(false);
  });

  it("keeps you in voice, listening, if the microphone is refused later", async () => {
    const a = person(A);
    await a.engine.join({ listenOnly: true });
    a.mic.failWith("NotAllowedError");
    expect(await a.engine.enableMic()).toBe(false);
    expect(a.snap()).toMatchObject({ phase: "active", listenOnly: true, mic: { state: "denied" } });
  });

  it("notices an unplugged microphone, stops sending it and says so", async () => {
    const a = person(A);
    const b = person(B);
    await joinAll(a, b);
    a.mic.tracks[0]!.unplug();
    await converge();
    expect(a.snap().mic.state).toBe("unavailable");
    expect(a.snap().mic.message?.title).toContain("disconnected");
    expect(a.snap().listenOnly).toBe(true);
    expect(network.of(A, B)[0]!.transceivers[0]!.sender.track).toBeNull();
    expect(server.sessions.get(A)!.listenOnly).toBe(true);
    expect(a.snap().phase).toBe("active"); // still in voice, still hearing everyone
    expect(linkOf(a, B)).toBe("connected");
  });
});

describe("choosing a microphone", () => {
  it("switches device live: new track on every connection, old one stopped, others unaffected", async () => {
    const a = person(A);
    const b = person(B);
    const c = person(C);
    await joinAll(a, b, c);
    const first = a.mic.tracks[0]!;
    expect(await a.engine.selectDevice("usb-mic")).toBe(true);
    expect(a.mic.requests.at(-1)).toMatchObject({ audio: { deviceId: { exact: "usb-mic" } } });
    const second = a.mic.tracks[1]!;
    expect(first.stopped).toBe(true);
    expect(second.stopped).toBe(false);
    for (const pc of network.of(A)) expect(pc.transceivers[0]!.sender.track).toBe(second);
    expect(a.snap().mic.deviceId).toBe("usb-mic");
    expect(a.snap().summary).toBe("connected");
    expect(a.levels.watched.has(A)).toBe(true);
  });

  it("keeps a muted microphone muted after switching", async () => {
    const a = person(A);
    await a.engine.join();
    await a.engine.setMuted(true);
    await a.engine.selectDevice("usb-mic");
    expect(a.mic.tracks[1]!.enabled).toBe(false);
  });

  it("keeps the working microphone if the new one cannot be opened", async () => {
    const a = person(A);
    await a.engine.join();
    a.mic.failWith("NotReadableError");
    expect(await a.engine.selectDevice("usb-mic")).toBe(false);
    expect(a.mic.tracks[0]!.stopped).toBe(false);
    expect(a.snap().mic.state).toBe("on");
    expect(a.snap().mic.message?.title).toContain("in use");
  });

  it("refreshes the device list when devices change", async () => {
    const a = person(A);
    await a.engine.join();
    let changes = 0;
    a.engine.subscribe(() => (changes += 1));
    [...a.hooks.deviceChange].forEach((listener) => listener());
    await vi.advanceTimersByTimeAsync(10);
    expect(changes).toBeGreaterThan(0);
  });
});

describe("when a connection drops", () => {
  it("shows 'reconnecting', then 'connected' after the browser recovers by itself", async () => {
    const a = person(A);
    const b = person(B);
    await joinAll(a, b);
    network.of(A, B)[0]!.setState("disconnected");
    expect(linkOf(a, B)).toBe("reconnecting");
    expect(a.snap().summary).toBe("connecting");
    network.of(A, B)[0]!.setState("connected");
    expect(linkOf(a, B)).toBe("connected");
  });

  it("asks for fresh network paths (ICE restart) from the offerer if it stays disconnected", async () => {
    const a = person(A); // A offers to B
    const b = person(B);
    await joinAll(a, b);
    const aPc = network.of(A, B)[0]!;
    const linkBefore = server.log.find((s) => s.kind === "offer")!;
    aPc.setState("disconnected");
    await vi.advanceTimersByTimeAsync(4_100);
    expect(aPc.restarted).toBe(1);
    const offers = server.log.filter((s) => s.kind === "offer");
    expect(offers).toHaveLength(2);
    expect((offers[1]!.data as { link: string }).link).toBe((linkBefore.data as { link: string }).link); // same connection, new offer
    expect(aPc.offers[1]).toContain("restart");
  });

  it("does not restart from the answering side (only the offerer ever offers)", async () => {
    const a = person(A);
    const b = person(B);
    await joinAll(a, b);
    network.of(B, A)[0]!.setState("disconnected");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(network.of(B, A)[0]!.restarted).toBe(0);
    expect(server.log.filter((s) => s.kind === "offer" && s.from === B)).toHaveLength(0);
  });

  it("rebuilds a failed connection with a new attempt, and the audio comes back", async () => {
    const a = person(A);
    const b = person(B);
    await joinAll(a, b);
    const oldA = network.of(A, B)[0]!;
    const oldB = network.of(B, A)[0]!;
    oldA.setState("failed");
    expect(linkOf(a, B)).toBe("reconnecting");
    expect(oldA.closed).toBe(true); // the broken one is torn down at once
    expect(a.audio.attached.has(B)).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000); // first retry waits 1 second
    await converge();
    expect(oldB.closed).toBe(true);
    expect(network.of(A, B)).toHaveLength(1);
    expect(network.of(A, B)[0]).not.toBe(oldA);
    expect(linkOf(a, B)).toBe("connected");
    expect(linkOf(b, A)).toBe("connected");
    expect(a.audio.attached.has(B)).toBe(true);
    expect(a.snap().participants.find((p) => p.userId === B)!.attempts).toBe(0); // healthy again
  });

  it("recovers when the ANSWERING side is the one that failed", async () => {
    const a = person(A);
    const b = person(B);
    await joinAll(a, b);
    network.of(B, A)[0]!.setState("failed");
    await vi.advanceTimersByTimeAsync(1_000);
    await converge();
    expect(linkOf(a, B)).toBe("connected");
    expect(linkOf(b, A)).toBe("connected");
  });

  it("gives up honestly after the retries are used up, and lets you try again", async () => {
    const a = person(A);
    const b = person(B);
    await joinAll(a, b);
    // The network never connects from now on: every new attempt fails at once.
    const failAll = () => {
      for (const pc of network.of(A, B)) if (!pc.everConnected) pc.setState("failed");
    };
    network.of(A, B)[0]!.setState("failed");
    for (let round = 0; round < 6; round += 1) {
      await vi.advanceTimersByTimeAsync(16_000);
      failAll();
    }
    expect(linkOf(a, B)).toBe("failed");
    expect(a.snap().summary).toBe("failed"); // never "connected" when it is not
    expect(a.snap().phase).toBe("active"); // still in voice, still able to retry
    a.engine.retryPeer(B);
    await converge();
    expect(linkOf(a, B)).toBe("connected");
  });

  it("calls a connection failed if it never comes up within 15 seconds, and retries", async () => {
    const a = person(A);
    const b = person(B);
    await a.engine.join();
    await b.engine.join();
    await vi.advanceTimersByTimeAsync(300); // offers exchanged, but the network never settles
    expect(linkOf(a, B)).toBe("connecting");
    await vi.advanceTimersByTimeAsync(15_100);
    expect(["reconnecting", "connecting"]).toContain(linkOf(a, B));
    expect(a.snap().participants.find((p) => p.userId === B)!.attempts).toBeGreaterThan(0);
  });
});

describe("one session per person", () => {
  it("ends the older tab when the same person joins from another one", async () => {
    const first = person(A);
    const b = person(B);
    await joinAll(first, b);
    const tracks = first.mic.tracks[0]!;
    const secondTab = person(A);
    await secondTab.engine.join();
    await vi.advanceTimersByTimeAsync(15_100); // the old tab's next heartbeat is refused
    await converge();
    expect(first.snap().phase).toBe("idle");
    expect(first.snap().notice).toContain("another place");
    expect(tracks.stopped).toBe(true);
    expect(network.of(A).filter((pc) => pc.owner === A && !pc.closed).length).toBeGreaterThan(0); // the new tab has its own connections
    expect(secondTab.snap().phase).toBe("active");
  });

  it("ends your voice if the server dropped your session (stale, removed, room closed)", async () => {
    const a = person(A);
    const b = person(B);
    await joinAll(a, b);
    server.drop(A);
    await converge();
    expect(a.snap().phase).toBe("idle");
    expect(a.snap().notice).not.toBeNull();
    expect(a.mic.tracks[0]!.stopped).toBe(true);
    expect(network.of(A)).toHaveLength(0);
  });

  it("keeps the session alive with heartbeats every 15 seconds", async () => {
    const a = person(A);
    await a.engine.join();
    const before = server.sessions.get(A)!.lastSeen;
    await vi.advanceTimersByTimeAsync(15_100);
    expect(server.sessions.get(A)!.lastSeen).toBeGreaterThan(before);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(a.snap().phase).toBe("active");
  });

  it("goes quiet and tidy if the whole room is full", async () => {
    const people = [A, B, C, D, ...[5, 6, 7, 8, 9].map((n) => `00000000-0000-4000-8000-00000000001${n}`)].map(person);
    for (const p of people.slice(0, 8)) expect(await p.engine.join()).toBe(true);
    const ninth = people[8]!;
    expect(await ninth.engine.join()).toBe(false);
    expect(ninth.snap()).toMatchObject({ phase: "idle", error: { kind: "full" } });
    expect(ninth.mic.tracks[0]!.stopped).toBe(true); // the microphone it opened was released
    expect(ninth.backend.closed).toBe(true);
  });

  it("cleans up if the live channels cannot be opened", async () => {
    const a = person(A);
    a.backend.failConnect = new Error("channel timed out");
    expect(await a.engine.join()).toBe(false);
    expect(a.snap()).toMatchObject({ phase: "idle", error: { kind: "other" } });
    expect(a.mic.tracks[0]!.stopped).toBe(true);
    expect(server.sessions.size).toBe(0);
  });
});

describe("hostile or stale messages", () => {
  async function pair() {
    const a = person(A);
    const b = person(B);
    await joinAll(a, b);
    return { a, b };
  }
  const base = (from: string, to: string) => ({ from, fromSession: server.sessions.get(from)!.sessionId, toSession: server.sessions.get(to)!.sessionId });

  it("ignores a message meant for an older session of mine", async () => {
    const { a, b } = await pair();
    const pcs = network.all.length;
    server.inject(B, { from: A, fromSession: server.sessions.get(A)!.sessionId, toSession: "ffffffff-ffff-4fff-8fff-ffffffffffff", kind: "offer", data: { link: "abcdef0123456789", type: "offer", sdp: "offer from X" } });
    await converge();
    expect(network.all.length).toBe(pcs);
    expect(linkOf(b, A)).toBe("connected");
    void a;
  });

  it("ignores an offer from the person who is not allowed to offer to me, and leaves my working connection untouched", async () => {
    const { a } = await pair();
    const working = network.of(A, B)[0]!;
    const totalConnections = network.all.length;
    // B has the larger id, so B must never offer to A. If it were obeyed, a hostile
    // participant could tear down everyone's healthy connection again and again.
    server.inject(A, { ...base(B, A), kind: "offer", data: { link: "abcdef0123456789", type: "offer", sdp: "offer from B #9" } });
    await converge();
    expect(working.closed).toBe(false);
    expect(network.all.length).toBe(totalConnections); // nothing was torn down or rebuilt
    expect(linkOf(a, B)).toBe("connected");
    expect(server.log.filter((s) => s.kind === "answer" && s.from === A)).toHaveLength(0);
    expect(server.log.filter((s) => s.kind === "hangup")).toHaveLength(0);
  });

  it("ignores signals from someone who is not in voice, without crashing or opening anything", async () => {
    const { a } = await pair();
    const pcs = network.all.length;
    server.inject(A, { from: D, fromSession: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", toSession: server.sessions.get(A)!.sessionId, kind: "candidates", data: [{ link: "abcdef0123456789", candidate: "x" }] });
    await converge();
    expect(network.all.length).toBe(pcs);
    expect(a.snap().participants.map((p) => p.userId)).toEqual([A, B]);
  });

  it("ignores a signal for a connection attempt that is not the current one", async () => {
    const { a } = await pair();
    const aPc = network.of(A, B)[0]!;
    const before = aPc.addedCandidates.length;
    server.inject(A, { ...base(B, A), kind: "candidates", data: [{ link: "0000000000000000", candidate: "candidate:9 stale" }] });
    server.inject(A, { ...base(B, A), kind: "hangup", data: { link: "0000000000000000", reason: "failed" } });
    await converge();
    expect(aPc.addedCandidates.length).toBe(before);
    expect(aPc.closed).toBe(false);
    expect(linkOf(a, B)).toBe("connected");
  });

  it("keeps connection details that arrive before their offer, then uses them", async () => {
    const a = person(A);
    const b = person(B);
    server.delay.offer = 600; // the network delivers A's offer late; A's candidates (sent 120 ms later) overtake it
    await a.engine.join();
    await b.engine.join();
    await vi.advanceTimersByTimeAsync(400);
    expect(server.log.some((s) => s.kind === "candidates" && s.from === A)).toBe(true);
    expect(network.of(B, A)).toHaveLength(0); // B has no connection for A yet: the offer has not arrived
    await vi.advanceTimersByTimeAsync(1_000);
    await converge();
    const bPc = network.of(B, A)[0]!;
    expect(bPc.addedCandidates.some((c) => c.candidate?.includes("owner=" + A))).toBe(true);
    expect(linkOf(b, A)).toBe("connected");
    expect(linkOf(a, B)).toBe("connected");
  });

  it("never sends a message the server would refuse (every outgoing shape passes the real validator)", async () => {
    const a = person(A);
    const b = person(B);
    const c = person(C);
    await joinAll(a, b, c);
    network.of(A, B)[0]!.setState("failed");
    await vi.advanceTimersByTimeAsync(2_000);
    await converge();
    await a.engine.leave();
    await converge();
    expect(server.refused).toEqual([]);
  });
});

describe("local controls", () => {
  it("lets you silence one person for yourself only", async () => {
    const a = person(A);
    const b = person(B);
    await joinAll(a, b);
    a.engine.setPersonMuted(B, true);
    expect(a.audio.mutedPeople.has(B)).toBe(true);
    expect(a.snap().participants.find((p) => p.userId === B)!.mutedByMe).toBe(true);
    expect(server.sessions.get(B)!.muted).toBe(false); // nobody else is affected
    a.engine.setPersonMuted(B, false);
    expect(a.audio.mutedPeople.has(B)).toBe(false);
  });

  it("sets the output volume between 0 and 1", async () => {
    const a = person(A);
    await a.engine.join();
    a.engine.setOutputVolume(0.4);
    expect(a.audio.volume).toBe(0.4);
    a.engine.setOutputVolume(7);
    expect(a.audio.volume).toBe(1);
    a.engine.setOutputVolume(-3);
    expect(a.audio.volume).toBe(0);
  });

  it("ends your session as the page closes (best effort)", async () => {
    const a = person(A);
    await a.engine.join();
    const session = a.snap().sessionId!;
    [...a.hooks.pageHide].forEach((listener) => listener());
    expect(a.backend.unloadCalls).toEqual([session]);
  });

  it("checks in again straight away when the network comes back", async () => {
    const a = person(A);
    await a.engine.join();
    const before = server.sessions.get(A)!.lastSeen;
    [...a.hooks.online].forEach((listener) => listener());
    await vi.advanceTimersByTimeAsync(10);
    expect(server.sessions.get(A)!.lastSeen).toBeGreaterThan(before);
  });

  it("publishes a new snapshot only when something changed (stable between changes)", async () => {
    const a = person(A);
    await a.engine.join();
    const one = a.snap();
    expect(a.snap()).toBe(one);
    await a.engine.setMuted(true);
    expect(a.snap()).not.toBe(one);
  });

  it("can have its notice and error dismissed", async () => {
    const a = person(A);
    a.backend.failConnect = new Error("x");
    await a.engine.join();
    expect(a.snap().error).not.toBeNull();
    a.engine.dismissError();
    expect(a.snap().error).toBeNull();
  });
});

describe("track types", () => {
  it("never leaves a microphone running after any exit", async () => {
    const tracks: FakeTrack[] = [];
    for (const exit of ["leave", "drop", "unplug"] as const) {
      const server2 = new FakeVoiceServer();
      server = server2;
      const p = person(A);
      await p.engine.join();
      tracks.push(...p.mic.tracks);
      if (exit === "leave") await p.engine.leave();
      else if (exit === "drop") {
        server2.drop(A);
        await converge();
      } else {
        p.mic.tracks[0]!.unplug();
        await p.engine.leave();
      }
    }
    expect(tracks.every((t) => t.stopped || t.readyState === "ended")).toBe(true);
  });
});

describe("video calls: a camera in the same connections", () => {
  beforeEach(() => {
    network.withVideo = true;
    vi.stubGlobal("MediaStream", FakeStream);
  });
  afterEach(() => vi.unstubAllGlobals());

  const other = (p: Person, id: string) => p.snap().participants.find((x) => x.userId === id)!;
  const videoSender = (owner: string) => network.of(owner)[0]!.getTransceivers().find((t) => t.receiver.track.kind === "video")!.sender;

  it("asks for the camera only when switched on, and the other person then sees a picture", async () => {
    const a = person(A);
    const b = person(B);
    await joinAll(a, b);
    expect(a.mic.requests.every((r) => !r.video)).toBe(true);
    expect(other(b, A).video).toBeNull();

    expect(await a.engine.setCamera(true)).toBe(true);
    await converge(2);
    expect(a.snap().camera.state).toBe("on");
    expect(a.mic.requests.at(-1)).toMatchObject({ audio: false });
    expect(videoSender(A).track?.kind).toBe("video");
    expect(other(a, A).video).not.toBeNull();
    expect(other(b, A).video).not.toBeNull();
    // Voice is untouched.
    expect(linkOf(a, B)).toBe("connected");
  });

  it("stops the camera and takes the picture away when switched off, and again when leaving", async () => {
    const a = person(A);
    const b = person(B);
    await joinAll(a, b);
    await a.engine.setCamera(true);
    const first = a.mic.tracks.at(-1) as FakeTrack;
    await a.engine.setCamera(false);
    await converge(2);
    expect(first.stopped).toBe(true);
    expect(videoSender(A).track).toBeNull();
    expect(other(b, A).video).toBeNull();

    await a.engine.setCamera(true);
    const second = a.mic.tracks.at(-1) as FakeTrack;
    await a.engine.leave();
    expect(second.stopped).toBe(true);
  });

  it("shows a camera that was already on to someone who joins later", async () => {
    const a = person(A);
    await joinAll(a);
    await a.engine.setCamera(true);
    const b = person(B);
    await joinAll(b);
    expect(other(b, A).video).not.toBeNull();
  });

  it("says plainly when the camera is refused, and stays in the call", async () => {
    const a = person(A);
    await joinAll(a);
    a.mic.failWith("NotAllowedError");
    expect(await a.engine.setCamera(true)).toBe(false);
    expect(a.snap().camera).toMatchObject({ state: "off", message: { title: "The camera was not allowed" } });
    expect(a.snap().phase).toBe("active");
  });

  it("sends each person less picture as more join, and keeps the offer to two video formats", () => {
    expect(videoBitrateFor(1)).toBe(600_000);
    expect(videoBitrateFor(5)).toBe(300_000);
    expect(videoBitrateFor(20)).toBe(180_000);
    const codecs = videoCodecsToOffer({ codecs: ["video/VP8", "video/rtx", "video/VP9", "video/AV1", "video/H264", "video/ulpfec"].map((mimeType) => ({ mimeType })) });
    expect(codecs!.map((c) => c.mimeType)).toEqual(["video/VP8", "video/rtx", "video/H264"]);
    expect(videoCodecsToOffer({ codecs: [{ mimeType: "video/rtx" }] })).toBeNull();
  });
});
