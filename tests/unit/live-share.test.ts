import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LiveConfig, LiveConnection } from "@/features/live-rooms/hooks/live-client";
import { LiveShare, SHARE_CLOSE_DELAY_MS } from "@/features/live-rooms/hooks/live-share";
import { TopicShare, type TopicListener } from "@/features/live-rooms/hooks/live-topics";

const CONFIG: LiveConfig = { supabaseUrl: "https://project.example.co", publishableKey: "sb_publishable_test", viewerId: "me" };

/** A stand-in for one real connection: a client that remembers its channels. */
function rawConnection() {
  const channels: FakeChannel[] = [];
  /** While set, a channel stays on the connection until this is called (a slow leave). */
  const slow: { release: (() => void) | null; pending: (() => void)[] } = { release: null, pending: [] };
  const removeChannel = vi.fn(async (channel: FakeChannel) => {
    if (slow.release) await new Promise<void>((resolve) => slow.pending.push(resolve));
    const at = channels.indexOf(channel);
    if (at >= 0) channels.splice(at, 1);
    return "ok";
  });
  const client = {
    channel: (topic: string, options?: unknown) => {
      const channel = new FakeChannel(`realtime:${topic}`);
      channel.options = options;
      channels.push(channel);
      return channel;
    },
    getChannels: () => [...channels],
    removeChannel,
    rpc: vi.fn(async () => ({ data: 1, error: null })),
    custom: 42,
    /** Needs its owner: it reads `this`, like the real client's methods do. */
    whoAmI(this: { custom: number }) {
      return this.custom;
    },
  };
  const close = vi.fn();
  const connection = { client, currentToken: () => "token", close } as unknown as LiveConnection;
  return { connection, channels, removeChannel, close, client, slow };
}

class FakeChannel {
  readonly handlers: (() => void)[] = [];
  options: unknown;
  statusCallback: ((state: string) => void) | null = null;
  constructor(readonly topic: string) {}
  on(_type: string, _filter: unknown, callback: () => void) {
    this.handlers.push(callback);
    return this;
  }
  subscribe(callback?: (state: string) => void) {
    this.statusCallback = callback ?? null;
    return this;
  }
  emit() {
    for (const handler of this.handlers) handler();
  }
  state(state: string) {
    this.statusCallback?.(state);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("LiveShare", () => {
  function setup() {
    const raws: ReturnType<typeof rawConnection>[] = [];
    const create = vi.fn(async () => {
      const raw = rawConnection();
      raws.push(raw);
      return raw.connection;
    });
    return { share: new LiveShare(create), create, raws };
  }

  it("makes ONE real connection however many callers ask, even all at once", async () => {
    const { share, create } = setup();
    const leases = await Promise.all([share.open(CONFIG), share.open(CONFIG), share.open(CONFIG)]);
    expect(create).toHaveBeenCalledTimes(1);
    expect(share.stats()).toEqual({ connections: 1, holders: 3 });
    expect(new Set(leases.map((lease) => lease.client)).size).toBe(3); // each has its own view of the one client
  });

  it("passes everything except channels straight through to the real client", async () => {
    const { share, raws } = setup();
    const lease = await share.open(CONFIG);
    await lease.client.rpc("anything");
    expect(raws[0]!.client.rpc).toHaveBeenCalledWith("anything");
    expect((lease.client as unknown as { custom: number }).custom).toBe(42);
    expect(lease.currentToken()).toBe("token");
  });

  it("methods taken off the client still work (they keep their owner)", async () => {
    const { share } = setup();
    const lease = await share.open(CONFIG);
    const { whoAmI } = lease.client as unknown as { whoAmI: () => number };
    expect(whoAmI()).toBe(42);
  });

  it("a lease leaves only the channels it joined", async () => {
    const { share, raws } = setup();
    const a = await share.open(CONFIG);
    const b = await share.open(CONFIG);
    a.client.channel("alpha");
    a.client.channel("alpha-two");
    b.client.channel("beta");
    a.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(raws[0]!.channels.map((channel) => channel.topic)).toEqual(["realtime:beta"]);
    expect(raws[0]!.close).not.toHaveBeenCalled();
  });

  it("removeAllChannels through a lease removes only that lease's channels", async () => {
    const { share, raws } = setup();
    const a = await share.open(CONFIG);
    const b = await share.open(CONFIG);
    a.client.channel("alpha");
    b.client.channel("beta");
    await a.client.removeAllChannels();
    expect(raws[0]!.channels.map((channel) => channel.topic)).toEqual(["realtime:beta"]);
  });

  it("a channel the caller removed itself is not removed a second time when it closes", async () => {
    const { share, raws } = setup();
    const a = await share.open(CONFIG);
    const channel = a.client.channel("alpha");
    await a.client.removeChannel(channel);
    a.close();
    expect(raws[0]!.removeChannel).toHaveBeenCalledTimes(1);
  });

  it("closes the real connection only after the last holder has gone and the delay has passed", async () => {
    const { share, raws } = setup();
    const a = await share.open(CONFIG);
    const b = await share.open(CONFIG);
    a.close();
    await vi.advanceTimersByTimeAsync(SHARE_CLOSE_DELAY_MS * 3);
    expect(raws[0]!.close).not.toHaveBeenCalled(); // b still holds it
    b.close();
    await vi.advanceTimersByTimeAsync(SHARE_CLOSE_DELAY_MS - 1);
    expect(raws[0]!.close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(raws[0]!.close).toHaveBeenCalledTimes(1);
    expect(share.stats()).toEqual({ connections: 0, holders: 0 });
  });

  it("someone taking hold again within the delay cancels the close and reuses the connection", async () => {
    const { share, create, raws } = setup();
    const a = await share.open(CONFIG);
    a.close();
    await vi.advanceTimersByTimeAsync(SHARE_CLOSE_DELAY_MS - 500);
    const b = await share.open(CONFIG);
    await vi.advanceTimersByTimeAsync(SHARE_CLOSE_DELAY_MS * 2);
    expect(create).toHaveBeenCalledTimes(1);
    expect(raws[0]!.close).not.toHaveBeenCalled();
    b.close();
  });

  it("after the real connection closed, the next caller gets a new one", async () => {
    const { share, create } = setup();
    const a = await share.open(CONFIG);
    a.close();
    await vi.advanceTimersByTimeAsync(SHARE_CLOSE_DELAY_MS + 1);
    await share.open(CONFIG);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("closing a lease twice lets go only once", async () => {
    const { share, raws } = setup();
    const a = await share.open(CONFIG);
    const b = await share.open(CONFIG);
    a.close();
    a.close();
    a.close();
    expect(share.stats().holders).toBe(1);
    await vi.advanceTimersByTimeAsync(SHARE_CLOSE_DELAY_MS * 2);
    expect(raws[0]!.close).not.toHaveBeenCalled();
    b.close();
  });

  it("a different signed-in person never reuses the connection: the old one is closed at once", async () => {
    const { share, create, raws } = setup();
    const mine = await share.open(CONFIG);
    mine.client.channel("mine");
    const theirs = await share.open({ ...CONFIG, viewerId: "someone-else" });
    await vi.advanceTimersByTimeAsync(0);
    expect(create).toHaveBeenCalledTimes(2);
    expect(raws[0]!.close).toHaveBeenCalledTimes(1);
    expect(raws[1]!.close).not.toHaveBeenCalled();
    // The old holder letting go later cannot disturb the new person's connection.
    mine.close();
    await vi.advanceTimersByTimeAsync(SHARE_CLOSE_DELAY_MS * 2);
    expect(raws[1]!.close).not.toHaveBeenCalled();
    expect(share.stats()).toEqual({ connections: 1, holders: 1 });
    theirs.close();
  });

  it("a caller that does not say who is signed in shares the connection, whichever came first", async () => {
    const { viewerId: _ignored, ...withoutViewer } = CONFIG;
    void _ignored;
    const first = setup();
    await first.share.open(CONFIG);
    await first.share.open(withoutViewer);
    expect(first.create).toHaveBeenCalledTimes(1);

    const second = setup();
    await second.share.open(withoutViewer);
    await second.share.open(CONFIG);
    expect(second.create).toHaveBeenCalledTimes(1);
    expect(second.share.stats()).toEqual({ connections: 1, holders: 2 });
  });

  it("once a caller has said who is signed in, a caller naming someone else is still kept apart", async () => {
    const { viewerId: _ignored, ...withoutViewer } = CONFIG;
    void _ignored;
    const { share, create } = setup();
    await share.open(withoutViewer); // opened by a caller that did not say
    await share.open(CONFIG); // a later caller says who: now it is known
    await share.open({ ...CONFIG, viewerId: "someone-else" });
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("a different server never reuses the connection either", async () => {
    const { share, create } = setup();
    await share.open(CONFIG);
    await share.open({ ...CONFIG, supabaseUrl: "https://other.example.co" });
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("a failed open rejects every caller waiting on it and is forgotten, so the next caller tries again", async () => {
    let attempts = 0;
    const share = new LiveShare(async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("no live token");
      return rawConnection().connection;
    });
    const results = await Promise.allSettled([share.open(CONFIG), share.open(CONFIG)]);
    expect(results.map((result) => result.status)).toEqual(["rejected", "rejected"]);
    expect(share.stats()).toEqual({ connections: 0, holders: 0 });
    await share.open(CONFIG);
    expect(attempts).toBe(2);
  });

  it("a lease still works for plain HTTP calls after it was closed (a leave sent as the page closes)", async () => {
    const { share, raws } = setup();
    const lease = await share.open(CONFIG);
    lease.close();
    await lease.client.rpc("leave_voice");
    expect(raws[0]!.client.rpc).toHaveBeenCalledWith("leave_voice");
  });
});

describe("TopicShare", () => {
  function setup() {
    const raws: ReturnType<typeof rawConnection>[] = [];
    const share = new LiveShare(async () => {
      const raw = rawConnection();
      raws.push(raw);
      return raw.connection;
    });
    const topics = new TopicShare((config) => share.open(config));
    const listener = (): TopicListener & { messages: number; states: string[] } => {
      const value = { messages: 0, states: [] as string[], onMessage: () => void (value.messages += 1), onState: (state: string) => void value.states.push(state) };
      return value;
    };
    return { topics, share, raws, listener };
  }
  const flush = () => vi.advanceTimersByTimeAsync(0);

  it("joins a channel once however many listeners it has, and delivers each message to all of them", async () => {
    const { topics, raws, listener } = setup();
    const a = listener();
    const b = listener();
    topics.listen(CONFIG, "user:me", a);
    topics.listen(CONFIG, "user:me", b);
    await flush();
    expect(raws[0]!.channels).toHaveLength(1);
    raws[0]!.channels[0]!.emit();
    expect([a.messages, b.messages]).toEqual([1, 1]);
    expect(topics.stats()).toEqual({ channels: 1, listeners: 2 });
  });

  it("tells a listener that arrives late what the channel's state is, at once", async () => {
    const { topics, raws, listener } = setup();
    topics.listen(CONFIG, "user:me", listener());
    await flush();
    raws[0]!.channels[0]!.state("SUBSCRIBED");
    const late = listener();
    topics.listen(CONFIG, "user:me", late);
    expect(late.states).toEqual(["SUBSCRIBED"]);
  });

  it("leaves the channel only when the LAST listener leaves", async () => {
    const { topics, raws, listener } = setup();
    const stopA = topics.listen(CONFIG, "user:me", listener());
    const stopB = topics.listen(CONFIG, "user:me", listener());
    await flush();
    stopA();
    stopA(); // twice is harmless
    await flush();
    expect(raws[0]!.channels).toHaveLength(1);
    stopB();
    await flush();
    expect(raws[0]!.channels).toHaveLength(0);
    expect(topics.stats()).toEqual({ channels: 0, listeners: 0 });
  });

  it("a listener that has left hears nothing more, even from a message already being handed out", async () => {
    const { topics, raws, listener } = setup();
    const b = listener();
    let stopB = () => {};
    // `a` is first in line and, on hearing the message, makes `b` leave before `b`'s turn.
    topics.listen(CONFIG, "user:me", { onMessage: () => stopB(), onState: () => {} });
    stopB = topics.listen(CONFIG, "user:me", b);
    await flush();
    raws[0]!.channels[0]!.emit();
    expect(b.messages).toBe(0);
    expect(topics.stats()).toEqual({ channels: 1, listeners: 1 });
  });

  it("leaving and listening again straight away waits for the old channel to go, and joins exactly one", async () => {
    const { topics, raws, listener } = setup();
    for (let round = 0; round < 4; round += 1) {
      const stop = topics.listen(CONFIG, "user:me", listener());
      await flush();
      stop();
    }
    const last = listener();
    topics.listen(CONFIG, "user:me", last);
    await vi.advanceTimersByTimeAsync(10);
    expect(raws).toHaveLength(1); // one real connection the whole time
    expect(raws[0]!.channels.map((channel) => channel.topic)).toEqual(["realtime:user:me"]);
    raws[0]!.channels[0]!.emit();
    expect(last.messages).toBe(1);
  });

  it("listening again while the old copy of the channel is still leaving waits for it to be gone", async () => {
    const { topics, raws, listener } = setup();
    const stop = topics.listen(CONFIG, "user:me", listener());
    await flush();
    raws[0]!.slow.release = () => {}; // from now on a leave takes a while
    stop();
    const next = listener();
    topics.listen(CONFIG, "user:me", next);
    await flush();
    expect(raws[0]!.channels.map((channel) => channel.topic)).toEqual(["realtime:user:me"]); // only the OLD copy is there
    const old = raws[0]!.channels[0]!;

    raws[0]!.slow.release = null;
    for (const resolve of raws[0]!.slow.pending.splice(0)) resolve();
    await flush();
    expect(raws[0]!.channels).toHaveLength(1);
    expect(raws[0]!.channels[0]).not.toBe(old); // a NEW channel, not the old one handed back
    raws[0]!.channels[0]!.emit();
    expect(next.messages).toBe(1);
  });

  it("stopping before the connection finished opening joins nothing and lets go of the connection", async () => {
    const { topics, raws, listener, share } = setup();
    const stop = topics.listen(CONFIG, "user:me", listener());
    stop(); // before the open promise has resolved
    await vi.advanceTimersByTimeAsync(SHARE_CLOSE_DELAY_MS + 10);
    expect(raws[0]!.channels).toHaveLength(0);
    expect(share.stats()).toEqual({ connections: 0, holders: 0 });
    expect(raws[0]!.close).toHaveBeenCalledTimes(1);
  });

  it("different topics are different channels, on the one connection", async () => {
    const { topics, raws, listener } = setup();
    topics.listen(CONFIG, "user:me", listener());
    topics.listen(CONFIG, "feed:me", listener());
    await flush();
    expect(topics.stats().channels).toBe(2);
    expect(raws).toHaveLength(1);
    expect(raws[0]!.channels.map((channel) => channel.topic).sort()).toEqual(["realtime:feed:me", "realtime:user:me"]);
  });

  it("callers that do and do not say who is signed in still share one channel for the same topic", async () => {
    const { topics, raws, listener } = setup();
    const { viewerId: _ignored, ...withoutViewer } = CONFIG;
    void _ignored;
    topics.listen(CONFIG, "user:me", listener());
    topics.listen(withoutViewer, "user:me", listener());
    await flush();
    expect(topics.stats().channels).toBe(1);
    expect(raws[0]!.channels).toHaveLength(1);
  });

  it("when no connection can be made, listeners are told CHANNEL_ERROR and the next listener tries again", async () => {
    let attempts = 0;
    const topics = new TopicShare(async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("no live token");
      return rawConnection().connection;
    });
    const first: string[] = [];
    topics.listen(CONFIG, "user:me", { onMessage: () => {}, onState: (state) => first.push(state) });
    await flush();
    expect(first).toEqual(["CHANNEL_ERROR"]);
    expect(topics.stats().channels).toBe(0);
    topics.listen(CONFIG, "user:me", { onMessage: () => {}, onState: () => {} });
    await flush();
    expect(attempts).toBe(2);
    expect(topics.stats().channels).toBe(1);
  });

  it("joins a PRIVATE channel (the server then checks the person's token against its access rules)", async () => {
    const { topics, raws, listener } = setup();
    topics.listen(CONFIG, "user:me", listener());
    await flush();
    expect(raws[0]!.channels[0]!.options).toEqual({ config: { private: true } });
  });

  it("a listener that left during a state change does not hear it", async () => {
    const { topics, raws, listener } = setup();
    const b = listener();
    let stopB = () => {};
    topics.listen(CONFIG, "user:me", { onMessage: () => {}, onState: (state) => state === "CHANNEL_ERROR" && stopB() });
    stopB = topics.listen(CONFIG, "user:me", b);
    await flush();
    raws[0]!.channels[0]!.state("CHANNEL_ERROR");
    expect(b.states).toEqual([]);
  });

  it("channel states (dropped, timed out, closed) reach every listener", async () => {
    const { topics, raws, listener } = setup();
    const a = listener();
    const b = listener();
    topics.listen(CONFIG, "user:me", a);
    topics.listen(CONFIG, "user:me", b);
    await flush();
    const channel = raws[0]!.channels[0]!;
    channel.state("SUBSCRIBED");
    channel.state("CHANNEL_ERROR");
    channel.state("SUBSCRIBED");
    expect(a.states).toEqual(["SUBSCRIBED", "CHANNEL_ERROR", "SUBSCRIBED"]);
    expect(b.states).toEqual(a.states);
  });
});
