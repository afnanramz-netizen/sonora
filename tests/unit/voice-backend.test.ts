import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SupabaseVoiceBackend, peekVoiceParticipants } from "@/features/voice/engine/supabase-backend";
import type { VoiceBackendHandlers } from "@/features/voice/engine/types";

const ROOM = "11111111-1111-4111-8111-111111111111";
const ME = "22222222-2222-4222-8222-222222222222";
const THEM = "33333333-3333-4333-8333-333333333333";
const SESSION = "44444444-4444-4444-8444-444444444444";
const CONFIG = { supabaseUrl: "https://project.example.co", publishableKey: "sb_publishable_test" };

type Status = "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED";

class FakeChannel {
  readonly handlers: { event: string; callback: (message: unknown) => void }[] = [];
  statusCallback: ((status: Status) => void) | null = null;
  constructor(
    readonly topic: string,
    readonly options: unknown,
    private readonly firstStatus: Status | "never",
  ) {}
  on(_type: string, filter: { event: string }, callback: (message: unknown) => void) {
    this.handlers.push({ event: filter.event, callback });
    return this;
  }
  subscribe(callback: (status: Status) => void) {
    this.statusCallback = callback;
    const status = this.firstStatus;
    if (status !== "never") queueMicrotask(() => callback(status));
    return this;
  }
  emit(event: string, payload: unknown) {
    for (const handler of this.handlers.filter((h) => h.event === event)) handler.callback({ payload });
  }
}

function setup(options: { firstStatus?: Status | "never"; token?: string | null } = {}) {
  const channels: FakeChannel[] = [];
  const results: Record<string, unknown> = {};
  const errors: Record<string, unknown> = {};
  const rpc = vi.fn(async (...call: [name: string, args?: Record<string, unknown>]) => ({ data: results[call[0]] ?? null, error: errors[call[0]] ?? null }));
  const stale: { topic: string }[] = [];
  const removeChannel = vi.fn();
  const client = {
    channel: (topic: string, channelOptions: unknown) => {
      const channel = new FakeChannel(topic, channelOptions, options.firstStatus ?? "SUBSCRIBED");
      channels.push(channel);
      return channel;
    },
    removeChannel,
    getChannels: () => [...stale],
    rpc,
  };
  const close = vi.fn();
  const connection = { client, currentToken: () => (options.token === undefined ? "member-token" : options.token), close };
  const open = vi.fn(async () => connection);
  const backend = new SupabaseVoiceBackend(CONFIG, ROOM, ME, open as never);
  const handlers: VoiceBackendHandlers = { onSignal: vi.fn(), onParticipantsChanged: vi.fn(), onReconnected: vi.fn() };
  return { backend, channels, stale, results, errors, rpc, removeChannel, close, open, handlers, connection };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("connecting", () => {
  it("joins exactly two PRIVATE channels: the room's voice list and the signals addressed to me", async () => {
    const s = setup();
    await s.backend.connect(s.handlers);
    expect(s.channels.map((c) => c.topic)).toEqual([`voice:${ROOM}`, `voice-signal:${ROOM}:${ME}`]);
    for (const channel of s.channels) expect(channel.options).toEqual({ config: { private: true } });
    expect(s.open).toHaveBeenCalledTimes(1);
  });

  it("checks the database side first, so a missing migration or a non-member gets a clear answer before any channel opens", async () => {
    const s = setup();
    s.errors["list_voice_participants"] = { code: "PGRST202", message: "Could not find the function public.list_voice_participants" };
    await expect(s.backend.connect(s.handlers)).rejects.toMatchObject({ code: "PGRST202" });
    expect(s.channels).toHaveLength(0);
    const outsider = setup();
    outsider.errors["list_voice_participants"] = { message: "not_allowed" };
    await expect(outsider.backend.connect(outsider.handlers)).rejects.toMatchObject({ message: "not_allowed" });
    expect(outsider.channels).toHaveLength(0);
  });

  it("tells the engine when the list changed", async () => {
    const s = setup();
    await s.backend.connect(s.handlers);
    s.channels[0]!.emit("changed", { kind: "changed" });
    expect(s.handlers.onParticipantsChanged).toHaveBeenCalledTimes(1);
  });

  it("passes on a well-formed signal and drops a malformed one", async () => {
    const s = setup();
    await s.backend.connect(s.handlers);
    const good = { from: THEM, fromSession: SESSION, toSession: SESSION, kind: "hangup", data: { link: "abcdef0123456789" } };
    s.channels[1]!.emit("signal", good);
    expect(s.handlers.onSignal).toHaveBeenCalledWith(good);
    for (const bad of [null, "text", {}, { ...good, kind: "explode" }, { ...good, from: "someone" }, { ...good, data: { link: "x" } }]) s.channels[1]!.emit("signal", bad);
    expect(s.handlers.onSignal).toHaveBeenCalledTimes(1);
  });

  it("reports a channel that comes back after a drop, but not the first join", async () => {
    const s = setup();
    await s.backend.connect(s.handlers);
    expect(s.handlers.onReconnected).not.toHaveBeenCalled();
    s.channels[1]!.statusCallback!("SUBSCRIBED");
    expect(s.handlers.onReconnected).toHaveBeenCalledTimes(1);
  });

  it.each(["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"] as const)("fails to connect when a channel reports %s (no pretending)", async (status) => {
    const s = setup({ firstStatus: status });
    await expect(s.backend.connect(s.handlers)).rejects.toThrow(/channel/);
  });

  it("fails to connect if a channel never answers", async () => {
    const s = setup({ firstStatus: "never" });
    const attempt = s.backend.connect(s.handlers);
    const settled = expect(attempt).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(10_100);
    await settled;
  });
});

describe("calling the database functions", () => {
  it("uses the right function and arguments for each action, always with the room id", async () => {
    const s = setup();
    await s.backend.connect(s.handlers);
    await s.backend.join(SESSION, { muted: true, listenOnly: false });
    await s.backend.leave(SESSION);
    s.results["voice_heartbeat"] = true;
    s.results["update_voice_state"] = false;
    expect(await s.backend.heartbeat(SESSION)).toBe(true);
    expect(await s.backend.updateState(SESSION, { muted: false, listenOnly: true })).toBe(false);
    await s.backend.sendSignal(THEM, { kind: "hangup", data: { link: "abcdef0123456789", reason: "leaving" } });
    expect(s.rpc.mock.calls).toEqual([
      ["list_voice_participants", { p_room_id: ROOM }], // the check made while connecting
      ["join_voice", { p_room_id: ROOM, p_session_id: SESSION, p_muted: true, p_listen_only: false }],
      ["leave_voice", { p_room_id: ROOM, p_session_id: SESSION }],
      ["voice_heartbeat", { p_room_id: ROOM, p_session_id: SESSION }],
      ["update_voice_state", { p_room_id: ROOM, p_session_id: SESSION, p_muted: false, p_listen_only: true }],
      ["send_voice_signal", { p_room_id: ROOM, p_to_user: THEM, p_kind: "hangup", p_data: { link: "abcdef0123456789", reason: "leaving" } }],
    ]);
  });

  it("never sends a user id of its own for the sender (the database decides who is sending)", async () => {
    const s = setup();
    await s.backend.connect(s.handlers);
    await s.backend.sendSignal(THEM, { kind: "offer", data: { link: "abcdef0123456789", type: "offer", sdp: "v=0" } });
    const args = s.rpc.mock.calls.at(-1)![1] as Record<string, unknown>;
    expect(Object.keys(args).sort()).toEqual(["p_data", "p_kind", "p_room_id", "p_to_user"]);
  });

  it("maps the list to camel-case rows and treats nothing as an empty list", async () => {
    const s = setup();
    await s.backend.connect(s.handlers);
    s.results["list_voice_participants"] = [{ user_id: THEM, session_id: SESSION, muted: true, listen_only: false, joined_at: "2026-12-14T10:00:00Z" }];
    expect(await s.backend.list()).toEqual([{ userId: THEM, sessionId: SESSION, muted: true, listenOnly: false, joinedAt: "2026-12-14T10:00:00Z" }]);
    s.results["list_voice_participants"] = null;
    expect(await s.backend.list()).toEqual([]);
  });

  it("throws what the database said, so the reason can be shown", async () => {
    const s = setup();
    await s.backend.connect(s.handlers);
    s.errors["join_voice"] = { message: "voice_full", code: "54000" };
    await expect(s.backend.join(SESSION, { muted: false, listenOnly: false })).rejects.toMatchObject({ message: "voice_full" });
  });

  it("refuses to call anything before it is connected", async () => {
    const s = setup();
    await expect(s.backend.list()).rejects.toThrow(/not connected/);
  });
});

describe("leaving", () => {
  it("removes both channels and closes the connection", async () => {
    const s = setup();
    await s.backend.connect(s.handlers);
    s.backend.close();
    expect(s.removeChannel).toHaveBeenCalledTimes(2);
    expect(s.close).toHaveBeenCalledTimes(1);
    s.backend.close(); // safe twice
    expect(s.close).toHaveBeenCalledTimes(1);
  });

  it("can still end the session over plain HTTP just after closing", async () => {
    const s = setup();
    await s.backend.connect(s.handlers);
    s.backend.close();
    await expect(s.backend.leave(SESSION)).resolves.toBeUndefined();
    expect(s.rpc).toHaveBeenCalledWith("leave_voice", { p_room_id: ROOM, p_session_id: SESSION });
  });

  it("ends the session as the page closes, with a request that survives it", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const s = setup();
    await s.backend.connect(s.handlers);
    s.backend.leaveOnUnload(SESSION);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://project.example.co/rest/v1/rpc/leave_voice");
    expect(init).toMatchObject({ method: "POST", keepalive: true });
    expect(init.headers).toMatchObject({ Authorization: "Bearer member-token", apikey: "sb_publishable_test" });
    expect(JSON.parse(init.body as string)).toEqual({ p_room_id: ROOM, p_session_id: SESSION });
  });

  it("does nothing on page close if there is no token (the session then expires by itself)", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const s = setup({ token: null });
    await s.backend.connect(s.handlers);
    s.backend.leaveOnUnload(SESSION);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("peeking at who is in voice", () => {
  it("reads the list over plain HTTP, opens no channel, and always closes the connection", async () => {
    const s = setup();
    s.results["list_voice_participants"] = [{ user_id: THEM, session_id: SESSION, muted: false, listen_only: false, joined_at: "t" }];
    const rows = await peekVoiceParticipants(CONFIG, ROOM, s.open as never);
    expect(rows).toHaveLength(1);
    expect(s.channels).toHaveLength(0);
    expect(s.close).toHaveBeenCalledTimes(1);
  });

  it("closes the connection even when the call fails", async () => {
    const s = setup();
    s.errors["list_voice_participants"] = { message: "not_allowed" };
    await expect(peekVoiceParticipants(CONFIG, ROOM, s.open as never)).rejects.toMatchObject({ message: "not_allowed" });
    expect(s.close).toHaveBeenCalledTimes(1);
  });
});

describe("leaving while still connecting, and joining after an earlier copy", () => {
  it("closed while the connection is still opening: lets go of it at once and joins nothing", async () => {
    const s = setup();
    let open!: (value: typeof s.connection) => void;
    s.open.mockImplementationOnce(() => new Promise((resolve) => (open = resolve as never)));
    const attempt = s.backend.connect(s.handlers);
    const failed = expect(attempt).rejects.toThrow(/closed while/);
    s.backend.close();
    open(s.connection);
    await failed;
    expect(s.close).toHaveBeenCalledTimes(1);
    expect(s.channels).toHaveLength(0);
  });

  it("closed while the database check is running: joins nothing, even though the connection was already given", async () => {
    const s = setup();
    let answer!: (value: { data: unknown; error: unknown }) => void;
    s.rpc.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve as never)));
    const attempt = s.backend.connect(s.handlers);
    const failed = expect(attempt).rejects.toThrow(/closed while/);
    await vi.advanceTimersByTimeAsync(0);
    s.backend.close();
    answer({ data: [], error: null });
    await failed;
    expect(s.channels).toHaveLength(0);
    expect(s.close).toHaveBeenCalledTimes(1);
  });

  it("waits for an earlier copy of its channels to finish leaving before it joins them again", async () => {
    const s = setup();
    const first = { topic: `realtime:voice:${ROOM}` };
    const second = { topic: `realtime:voice-signal:${ROOM}:${ME}` };
    s.stale.push(first, second);
    const resolvers: (() => void)[] = [];
    s.removeChannel.mockImplementation(
      (channel: { topic: string }) =>
        new Promise<void>((resolve) => {
          resolvers.push(() => {
            s.stale.splice(s.stale.indexOf(channel), 1);
            resolve();
          });
        }),
    );
    const attempt = s.backend.connect(s.handlers);
    await vi.advanceTimersByTimeAsync(0);
    expect(s.channels).toHaveLength(0); // still waiting for the old copies to go
    while (resolvers.length > 0) {
      resolvers.shift()!();
      await vi.advanceTimersByTimeAsync(0);
    }
    await attempt;
    expect(s.removeChannel).toHaveBeenCalledWith(first);
    expect(s.removeChannel).toHaveBeenCalledWith(second);
    expect(s.channels.map((channel) => channel.topic)).toEqual([`voice:${ROOM}`, `voice-signal:${ROOM}:${ME}`]);
  });
});
