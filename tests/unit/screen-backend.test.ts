import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SupabaseScreenBackend } from "@/features/screen/engine/supabase-backend";
import type { ScreenBackendHandlers } from "@/features/screen/engine/types";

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
  const backend = new SupabaseScreenBackend(CONFIG, ROOM, ME, open as never);
  const handlers: ScreenBackendHandlers = { onSignal: vi.fn(), onShareChanged: vi.fn(), onReconnected: vi.fn() };
  return { backend, channels, stale, results, errors, rpc, removeChannel, close, open, handlers, connection };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const validOffer = { from: THEM, presenterSession: SESSION, kind: "offer", data: { link: "abcdef0123456789", type: "offer", sdp: "v=0" } };

describe("connecting", () => {
  it("joins exactly two PRIVATE channels: who is presenting, and the signals addressed to me", async () => {
    const s = setup();
    await s.backend.connect(s.handlers);
    expect(s.channels.map((c) => c.topic)).toEqual([`screen:${ROOM}`, `screen-signal:${ROOM}:${ME}`]);
    for (const channel of s.channels) expect(channel.options).toEqual({ config: { private: true } });
    expect(s.open).toHaveBeenCalledTimes(1);
  });

  it("checks the database side first, so a missing migration or a non-member gets a clear answer before any channel opens", async () => {
    const s = setup();
    s.errors["get_screen_share"] = { code: "PGRST202", message: "Could not find the function public.get_screen_share" };
    await expect(s.backend.connect(s.handlers)).rejects.toMatchObject({ code: "PGRST202" });
    expect(s.channels).toHaveLength(0);
    const outsider = setup();
    outsider.errors["get_screen_share"] = { message: "not_allowed" };
    await expect(outsider.backend.connect(outsider.handlers)).rejects.toMatchObject({ message: "not_allowed" });
    expect(outsider.channels).toHaveLength(0);
  });

  it("tells the engine when who is presenting changed", async () => {
    const s = setup();
    await s.backend.connect(s.handlers);
    s.channels[0]!.emit("changed", { kind: "changed" });
    expect(s.handlers.onShareChanged).toHaveBeenCalledTimes(1);
  });

  it("passes on a well-formed signal and drops a malformed one", async () => {
    const s = setup();
    await s.backend.connect(s.handlers);
    s.channels[1]!.emit("signal", validOffer);
    expect(s.handlers.onSignal).toHaveBeenCalledTimes(1);
    for (const bad of [null, {}, { ...validOffer, kind: "join" }, { ...validOffer, from: "nobody" }, { ...validOffer, data: {} }, "text", { ...validOffer, kind: "mute" }]) {
      s.channels[1]!.emit("signal", bad);
    }
    expect(s.handlers.onSignal).toHaveBeenCalledTimes(1);
  });

  it("rejects when a channel cannot be joined, or takes too long", async () => {
    const refused = setup({ firstStatus: "CHANNEL_ERROR" });
    await expect(refused.backend.connect(refused.handlers)).rejects.toThrow(/channel/);
    const slow = setup({ firstStatus: "never" });
    const pending = slow.backend.connect(slow.handlers);
    const assertion = expect(pending).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(11_000);
    await assertion;
  });

  it("reports a channel that dropped and came back", async () => {
    const s = setup();
    await s.backend.connect(s.handlers);
    s.channels[0]!.statusCallback?.("SUBSCRIBED");
    expect(s.handlers.onReconnected).toHaveBeenCalledTimes(1);
  });
});

describe("the database calls", () => {
  it("reads who is presenting, and says nobody when there is no row", async () => {
    const s = setup();
    await s.backend.connect(s.handlers);
    expect(await s.backend.get()).toBeNull();
    s.results["get_screen_share"] = [{ user_id: THEM, session_id: SESSION, surface: "window", started_at: "2026-12-14T10:00:00Z" }];
    expect(await s.backend.get()).toEqual({ userId: THEM, sessionId: SESSION, surface: "window", startedAt: "2026-12-14T10:00:00Z" });
  });

  it("never trusts an odd label from the database", async () => {
    const s = setup();
    await s.backend.connect(s.handlers);
    s.results["get_screen_share"] = [{ user_id: THEM, session_id: SESSION, surface: "<b>x</b>", started_at: "t" }];
    expect((await s.backend.get())?.surface).toBe("unknown");
  });

  it("starts, stops, beats and ends with the right function names and arguments", async () => {
    const s = setup();
    await s.backend.connect(s.handlers);
    s.results["screen_share_heartbeat"] = true;
    s.results["end_screen_share"] = true;
    await s.backend.start(SESSION, "browser");
    await s.backend.stop(SESSION);
    expect(await s.backend.heartbeat(SESSION)).toBe(true);
    expect(await s.backend.endShare()).toBe(true);
    const calls = s.rpc.mock.calls.map((call) => [call[0], call[1]]);
    expect(calls).toContainEqual(["start_screen_share", { p_room_id: ROOM, p_session_id: SESSION, p_surface: "browser" }]);
    expect(calls).toContainEqual(["stop_screen_share", { p_room_id: ROOM, p_session_id: SESSION }]);
    expect(calls).toContainEqual(["screen_share_heartbeat", { p_room_id: ROOM, p_session_id: SESSION }]);
    expect(calls).toContainEqual(["end_screen_share", { p_room_id: ROOM }]);
  });

  it("treats anything but true from a heartbeat as 'no longer presenting'", async () => {
    const s = setup();
    await s.backend.connect(s.handlers);
    for (const value of [false, null, "true", 1]) {
      s.results["screen_share_heartbeat"] = value;
      expect(await s.backend.heartbeat(SESSION)).toBe(false);
    }
  });

  it("sends a signal to ONE person and never says who it is from", async () => {
    const s = setup();
    await s.backend.connect(s.handlers);
    await s.backend.sendSignal(THEM, { kind: "watch", data: { link: "abcdef0123456789" } });
    const last = s.rpc.mock.calls.at(-1)!;
    expect(last[0]).toBe("send_screen_signal");
    expect(last[1]).toEqual({ p_room_id: ROOM, p_to_user: THEM, p_kind: "watch", p_data: { link: "abcdef0123456789" } });
    expect(JSON.stringify(last[1])).not.toContain(ME); // the database reads the sender from the login
  });

  it("passes database errors on, so the engine can explain them", async () => {
    const s = setup();
    await s.backend.connect(s.handlers);
    s.errors["start_screen_share"] = { message: "someone_is_presenting", code: "55006" };
    await expect(s.backend.start(SESSION, "monitor")).rejects.toMatchObject({ code: "55006" });
  });

  it("refuses to call anything before it is connected", async () => {
    const s = setup();
    await expect(s.backend.get()).rejects.toThrow(/not connected/);
  });
});

describe("the page closing", () => {
  it("ends the share with a request the browser will still send, using the member's own token", async () => {
    const fetchSpy = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetchSpy);
    const s = setup();
    await s.backend.connect(s.handlers);
    s.backend.stopOnUnload(SESSION);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://project.example.co/rest/v1/rpc/stop_screen_share");
    expect(init.keepalive).toBe(true);
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer member-token");
    expect(JSON.parse(init.body as string)).toEqual({ p_room_id: ROOM, p_session_id: SESSION });
  });

  it("does nothing without a token (the share then ends by itself)", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const s = setup({ token: null });
    await s.backend.connect(s.handlers);
    s.backend.stopOnUnload(SESSION);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("closing", () => {
  it("removes both channels and closes the connection", async () => {
    const s = setup();
    await s.backend.connect(s.handlers);
    s.backend.close();
    expect(s.removeChannel).toHaveBeenCalledTimes(2);
    expect(s.close).toHaveBeenCalledTimes(1);
  });

  it("is harmless before connecting and when called twice", () => {
    const s = setup();
    s.backend.close();
    s.backend.close();
    expect(s.removeChannel).not.toHaveBeenCalled();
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
    const first = { topic: `realtime:screen:${ROOM}` };
    const second = { topic: `realtime:screen-signal:${ROOM}:${ME}` };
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
    expect(s.channels.map((channel) => channel.topic)).toEqual([`screen:${ROOM}`, `screen-signal:${ROOM}:${ME}`]);
  });
});
