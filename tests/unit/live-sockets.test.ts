/**
 * Phase 11C: one live connection per tab.
 *
 * These tests run the REAL @supabase/supabase-js library (its Realtime socket, its
 * channels, its token handling) against a stand-in server (fake-realtime.ts), and
 * count what the browser would really open: sockets, token requests, joined channels.
 * Each "page" below is built from the same classes the app uses (the chat hub, the
 * shared channel listener, the voice and screen backends, the peek and heartbeat calls).
 * Before 11C the same scenarios opened one socket and two token requests for EACH of them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FAKE_KEY, FAKE_URL, FakeRealtime, settle } from "./fake-realtime";

const ME = "22222222-2222-4222-8222-222222222222";
const OTHER = "99999999-9999-4999-8999-999999999999";
const ROOM = "11111111-1111-4111-8111-111111111111";
const CONFIG = { supabaseUrl: FAKE_URL, publishableKey: FAKE_KEY, viewerId: ME };

let server: FakeRealtime;

async function load() {
  vi.resetModules(); // a fresh tab: no shared connection yet
  const client = await import("@/features/live-rooms/hooks/live-client");
  const topics = await import("@/features/live-rooms/hooks/live-topics");
  const { ChatHub } = await import("@/features/messaging/engine/hub");
  const voice = await import("@/features/voice/engine/supabase-backend");
  const screen = await import("@/features/screen/engine/supabase-backend");
  return { ...client, ...topics, ChatHub, voice, screen };
}

/** Awaits something that needs the fake server's timers to run. */
async function drive<T>(work: Promise<T>): Promise<T> {
  const result = work.then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );
  await settle(50);
  const done = await result;
  if ("error" in done) throw done.error;
  return done.value;
}

const handlers = () => ({
  onSignal: vi.fn(),
  onParticipantsChanged: vi.fn(),
  onShareChanged: vi.fn(),
  onReconnected: vi.fn(),
});

beforeEach(() => {
  vi.useFakeTimers();
  server = new FakeRealtime(ME);
  server.rpcAnswers["list_voice_participants"] = [];
  server.rpcAnswers["get_screen_share"] = [];
  server.install();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("one tab, one socket", () => {
  it("a dashboard page (chat, invitations, friends and feed all listening) opens ONE socket and asks for ONE token", async () => {
    const live = await load();
    const hub = new live.ChatHub(CONFIG);
    await drive(hub.acquire()); // the chat inbox, always on in the signed-in area
    const invitations = vi.fn();
    const friends = vi.fn();
    const feed = vi.fn();
    live.listenToTopic(CONFIG, `user:${ME}`, { onMessage: invitations, onState: () => {} });
    live.listenToTopic(CONFIG, `user:${ME}`, { onMessage: friends, onState: () => {} });
    live.listenToTopic(CONFIG, `feed:${ME}`, { onMessage: feed, onState: () => {} });
    await settle(50);

    expect(server.sockets).toHaveLength(1);
    expect(server.tokenRequests).toBe(1);
    // The two listeners of user:<me> share ONE channel (joined once), the feed has its own.
    expect(server.activeChannels()).toEqual({ [`user:${ME}`]: 1, [`feed:${ME}`]: 1 });

    server.broadcast(`user:${ME}`, "friend_request");
    await settle();
    expect(invitations).toHaveBeenCalledTimes(1);
    expect(friends).toHaveBeenCalledTimes(1);
    expect(feed).not.toHaveBeenCalled();
  });

  it("a room with voice, screen sharing, the heartbeat and the voice peek still uses ONE socket and ONE token", async () => {
    const live = await load();
    const hub = new live.ChatHub(CONFIG);
    await drive(hub.acquire());
    live.listenToTopic(CONFIG, `user:${ME}`, { onMessage: () => {}, onState: () => {} });

    // The room's own live channel, as the room hook joins it. (The room page's own settings do not say who is
    // signed in, which once made it look like a different person and split the tab into several sockets.)
    const { viewerId: _unknown, ...settingsWithoutViewer } = CONFIG;
    void _unknown;
    const room = await drive(live.openLiveConnection(settingsWithoutViewer));
    await live.dropChannel(room.client, `room:${ROOM}`);
    room.client.channel(`room:${ROOM}`, { config: { private: true, presence: { key: ME } } }).subscribe();

    const voice = new live.voice.SupabaseVoiceBackend(CONFIG, ROOM, ME);
    await drive(voice.connect(handlers()));
    const screen = new live.screen.SupabaseScreenBackend(CONFIG, ROOM, ME);
    await drive(screen.connect(handlers()));
    // The panel's "2 in voice" peek and the listening heartbeat only call the database.
    await drive(live.voice.peekVoiceParticipants(CONFIG, ROOM));
    const beat = await drive(live.openLiveConnection(CONFIG));
    await drive(beat.client.rpc("listening_heartbeat", { p_room_id: ROOM }) as unknown as Promise<unknown>);
    await settle(50);

    expect(server.sockets).toHaveLength(1);
    expect(server.tokenRequests).toBe(1);
    expect(server.rpcCalls).toEqual(expect.arrayContaining(["list_voice_participants", "get_screen_share", "listening_heartbeat"]));
    // Every channel the app joined is PRIVATE (the server then checks the person's token against its access rules).
    expect(server.joinPayloads.length).toBeGreaterThanOrEqual(6);
    for (const join of server.joinPayloads) expect((join.payload.config as { private?: boolean }).private).toBe(true);
    expect(server.activeChannels()).toEqual({
      [`user:${ME}`]: 1,
      [`room:${ROOM}`]: 1,
      [`voice:${ROOM}`]: 1,
      [`voice-signal:${ROOM}:${ME}`]: 1,
      [`screen:${ROOM}`]: 1,
      [`screen-signal:${ROOM}:${ME}`]: 1,
    });
  });

  it("leaving voice leaves only voice's channels, and never closes the socket under the room or the chat", async () => {
    const live = await load();
    const hub = new live.ChatHub(CONFIG);
    await drive(hub.acquire());
    const room = await drive(live.openLiveConnection(CONFIG));
    await live.dropChannel(room.client, `room:${ROOM}`);
    room.client.channel(`room:${ROOM}`, { config: { private: true } }).subscribe();
    const voice = new live.voice.SupabaseVoiceBackend(CONFIG, ROOM, ME);
    await drive(voice.connect(handlers()));

    voice.close();
    await settle(50);
    expect(server.activeChannels()).toEqual({ [`room:${ROOM}`]: 1 });
    expect(server.open).toHaveLength(1);

    // ...even long after: the room still holds the connection.
    await settle(10_000);
    expect(server.open).toHaveLength(1);
    expect(server.activeChannels()).toEqual({ [`room:${ROOM}`]: 1 });
  });

  it("closes the socket only after the last holder has gone and a short while has passed", async () => {
    const live = await load();
    const a = await drive(live.openLiveConnection(CONFIG));
    const b = await drive(live.openLiveConnection(CONFIG));
    a.client.channel("alpha", { config: { private: true } }).subscribe();
    b.client.channel("beta", { config: { private: true } }).subscribe();
    await settle(50);
    expect(server.activeChannels()).toEqual({ alpha: 1, beta: 1 });

    a.close();
    await settle(10_000);
    expect(server.activeChannels()).toEqual({ beta: 1 }); // alpha left, beta untouched, socket open
    expect(server.open).toHaveLength(1);

    b.close();
    await settle(1_000);
    expect(server.open).toHaveLength(1); // still inside the grace period
    await settle(3_000);
    expect(server.open).toHaveLength(0);
    expect(server.sockets).toHaveLength(1);
  });

  it("moving from one page to the next keeps the socket and the token (no reconnect)", async () => {
    const live = await load();
    const hub = new live.ChatHub(CONFIG);
    await drive(hub.acquire());

    const stopFriends = live.listenToTopic(CONFIG, `user:${ME}`, { onMessage: () => {}, onState: () => {} });
    await settle(50);
    stopFriends(); // the friends page goes away...
    const onFeed = vi.fn();
    live.listenToTopic(CONFIG, `feed:${ME}`, { onMessage: onFeed, onState: () => {} }); // ...and the feed page opens
    await settle(50);

    expect(server.sockets).toHaveLength(1);
    expect(server.tokenRequests).toBe(1);
    expect(server.activeChannels()).toEqual({ [`feed:${ME}`]: 1 });
    server.broadcast(`feed:${ME}`, "new");
    await settle();
    expect(onFeed).toHaveBeenCalledTimes(1);
  });

  it("opens a new socket (and asks for a new token) only after everything has been closed for a while", async () => {
    const live = await load();
    const first = await drive(live.openLiveConnection(CONFIG));
    first.client.channel("one", { config: { private: true } }).subscribe();
    await settle(50);
    first.close();
    await settle(5_000);
    expect(server.open).toHaveLength(0);

    const second = await drive(live.openLiveConnection(CONFIG));
    second.client.channel("two", { config: { private: true } }).subscribe();
    await settle(50);
    expect(server.sockets).toHaveLength(2);
    expect(server.open).toHaveLength(1);
    expect(server.tokenRequests).toBe(2);
    expect(server.activeChannels()).toEqual({ two: 1 });
  });
});

describe("reconnecting never duplicates a subscription", () => {
  it("a dropped network brings every channel back exactly once, and each message still arrives once", async () => {
    const live = await load();
    const hub = new live.ChatHub(CONFIG);
    await drive(hub.acquire());
    const friends = vi.fn();
    const feed = vi.fn();
    live.listenToTopic(CONFIG, `user:${ME}`, { onMessage: friends, onState: () => {} });
    live.listenToTopic(CONFIG, `user:${ME}`, { onMessage: friends, onState: () => {} });
    live.listenToTopic(CONFIG, `feed:${ME}`, { onMessage: feed, onState: () => {} });
    const voice = new live.voice.SupabaseVoiceBackend(CONFIG, ROOM, ME);
    const voiceHandlers = handlers();
    await drive(voice.connect(voiceHandlers));
    await settle(50);
    const before = server.activeChannels();
    expect(Object.values(before).every((count) => count === 1)).toBe(true);

    server.sockets[0]!.drop();
    await settle(30_000); // long enough for the library's reconnect timer

    expect(server.sockets.length).toBeGreaterThanOrEqual(2);
    expect(server.open).toHaveLength(1);
    expect(server.activeChannels()).toEqual(before); // every channel back, each exactly once
    // Each channel was joined once per socket, never twice on the same socket.
    for (const socket of server.sockets) expect(new Set(socket.joins).size).toBe(socket.joins.length);

    server.broadcast(`user:${ME}`, "x");
    server.broadcast(`feed:${ME}`, "x");
    await settle();
    expect(friends).toHaveBeenCalledTimes(2); // two listeners, one message each: no duplicate delivery
    expect(feed).toHaveBeenCalledTimes(1);
    expect(voiceHandlers.onReconnected).toHaveBeenCalled(); // the voice engine is told it was re-joined
  });

  it("closing and re-opening the same channel straight away (React does this) leaves exactly one join", async () => {
    const live = await load();
    const seen = vi.fn();
    for (let round = 0; round < 3; round += 1) {
      const stop = live.listenToTopic(CONFIG, `user:${ME}`, { onMessage: seen, onState: () => {} });
      await settle(5);
      stop();
    }
    const last = vi.fn();
    live.listenToTopic(CONFIG, `user:${ME}`, { onMessage: last, onState: () => {} });
    await settle(500);

    expect(server.joinsOf(`user:${ME}`)).toBe(1);
    expect(server.open).toHaveLength(1);
    server.broadcast(`user:${ME}`, "x");
    await settle();
    expect(last).toHaveBeenCalledTimes(1);
    expect(seen).not.toHaveBeenCalled(); // listeners that left hear nothing
  });

  it("re-joining a channel while its old copy is still leaving (a slow network) waits, and ends with one working join", async () => {
    server.leaveDelayMs = 2_000;
    const live = await load();
    const stop = live.listenToTopic(CONFIG, `user:${ME}`, { onMessage: () => {}, onState: () => {} });
    await settle(50);
    stop(); // the old copy is now leaving, and the server takes 2 seconds to say so
    const states: string[] = [];
    const heard = vi.fn();
    live.listenToTopic(CONFIG, `user:${ME}`, { onMessage: heard, onState: (state) => states.push(state) });
    await settle(10_000);

    expect(states).toEqual(["SUBSCRIBED"]); // joined cleanly, no error on the way
    expect(server.joinsOf(`user:${ME}`)).toBe(1);
    server.broadcast(`user:${ME}`, "x");
    await settle();
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("a voice backend made again straight after the last one closed (slow leave) joins both channels cleanly", async () => {
    server.leaveDelayMs = 2_000;
    const live = await load();
    const first = new live.voice.SupabaseVoiceBackend(CONFIG, ROOM, ME);
    await drive(first.connect(handlers()));
    first.close();
    const again = new live.voice.SupabaseVoiceBackend(CONFIG, ROOM, ME);
    const connecting = again.connect(handlers());
    await settle(10_000);
    await expect(connecting).resolves.toBeUndefined();
    expect(server.joinsOf(`voice:${ROOM}`)).toBe(1);
    expect(server.joinsOf(`voice-signal:${ROOM}:${ME}`)).toBe(1);
  });

  it("a screen backend made again straight after the last one closed (slow leave) joins both channels cleanly", async () => {
    server.leaveDelayMs = 2_000;
    const live = await load();
    const first = new live.screen.SupabaseScreenBackend(CONFIG, ROOM, ME);
    await drive(first.connect(handlers()));
    first.close();
    const again = new live.screen.SupabaseScreenBackend(CONFIG, ROOM, ME);
    const connecting = again.connect(handlers());
    await settle(10_000);
    await expect(connecting).resolves.toBeUndefined();
    expect(server.joinsOf(`screen:${ROOM}`)).toBe(1);
    expect(server.joinsOf(`screen-signal:${ROOM}:${ME}`)).toBe(1);
  });

  it("a voice backend made and closed and made again on the same room joins its channels once", async () => {
    const live = await load();
    for (let round = 0; round < 2; round += 1) {
      const voice = new live.voice.SupabaseVoiceBackend(CONFIG, ROOM, ME);
      await drive(voice.connect(handlers()));
      voice.close();
    }
    const again = new live.voice.SupabaseVoiceBackend(CONFIG, ROOM, ME);
    await drive(again.connect(handlers()));
    await settle(50);
    expect(server.joinsOf(`voice:${ROOM}`)).toBe(1);
    expect(server.joinsOf(`voice-signal:${ROOM}:${ME}`)).toBe(1);
    expect(server.open).toHaveLength(1);
  });

  it("a backend closed while it was still connecting joins nothing and leaves nothing behind", async () => {
    const live = await load();
    const voice = new live.voice.SupabaseVoiceBackend(CONFIG, ROOM, ME);
    const connecting = voice.connect(handlers());
    const outcome = connecting.then(
      () => "connected",
      (error: Error) => error.message,
    );
    voice.close(); // before the connection has even finished opening
    await settle(5_000);
    expect(await outcome).toMatch(/closed|connect/i);
    expect(server.activeChannels()).toEqual({});
    expect(server.open).toHaveLength(0);
  });
});

describe("one token", () => {
  it("many callers asking at the same moment make ONE token request", async () => {
    const live = await load();
    await Promise.all([1, 2, 3, 4, 5].map(() => drive(live.openLiveConnection(CONFIG))));
    expect(server.tokenRequests).toBe(1);
  });

  it("a token is renewed in time and pushed to every joined channel, with one request, not one per caller", async () => {
    server.tokenLifetimeSeconds = 600; // 10 minutes: renewed once it is within 5 minutes of running out
    const live = await load();
    const a = await drive(live.openLiveConnection(CONFIG));
    const b = await drive(live.openLiveConnection(CONFIG));
    a.client.channel("alpha", { config: { private: true } }).subscribe();
    b.client.channel("beta", { config: { private: true } }).subscribe();
    await settle(50);
    expect(server.tokenRequests).toBe(1);

    await settle(6 * 60_000); // heartbeats run; the token is now inside its last 5 minutes
    expect(server.tokenRequests).toBe(2);
    expect(server.pushedTokens.at(-1)).toBe("token-2");
    expect(server.pushedTokens.filter((token) => token === "token-2")).toHaveLength(2); // one push per joined channel
    expect(a.currentToken()).toBe("token-2");
  });
});

describe("a different person never gets this person's connection", () => {
  it("a token that belongs to someone else is refused, and no socket is opened", async () => {
    server.tokenUserId = OTHER; // the session in the cookie is not the person this page was built for
    const live = await load();
    await expect(drive(live.openLiveConnection(CONFIG))).rejects.toThrow();
    expect(server.sockets).toHaveLength(0);
  });

  it("signing in as someone else in the same tab opens a new connection at once, and closes the old one", async () => {
    const live = await load();
    const mine = await drive(live.openLiveConnection(CONFIG));
    mine.client.channel("mine", { config: { private: true } }).subscribe();
    await settle(50);
    expect(server.sockets).toHaveLength(1);

    server.tokenUserId = OTHER;
    const theirs = await drive(live.openLiveConnection({ ...CONFIG, viewerId: OTHER }));
    theirs.client.channel("theirs", { config: { private: true } }).subscribe();
    await settle(50);

    expect(server.tokenRequests).toBe(2); // the old token was not reused
    expect(server.activeChannels()).toEqual({ theirs: 1 }); // the old person's channels are gone
    expect(server.open).toHaveLength(1);
    expect(server.sockets).toHaveLength(2);
    mine.close(); // the old holder letting go later changes nothing for the new one
    await settle(10_000);
    expect(server.activeChannels()).toEqual({ theirs: 1 });
  });

  it("a failed open is not remembered: the next caller tries again", async () => {
    const live = await load();
    server.tokenRefused = true;
    await expect(drive(live.openLiveConnection(CONFIG))).rejects.toThrow();
    server.tokenRefused = false;
    const connection = await drive(live.openLiveConnection(CONFIG));
    connection.client.channel("again", { config: { private: true } }).subscribe();
    await settle(50);
    expect(server.activeChannels()).toEqual({ again: 1 });
  });

  it("listeners hear CHANNEL_ERROR when no live connection can be made, so their pages fall back to checking on a timer", async () => {
    const live = await load();
    server.tokenRefused = true;
    const states: string[] = [];
    live.listenToTopic(CONFIG, `user:${ME}`, { onMessage: () => {}, onState: (state) => states.push(state) });
    await settle(50);
    expect(states).toEqual(["CHANNEL_ERROR"]);
    expect(server.sockets).toHaveLength(0);
  });
});
