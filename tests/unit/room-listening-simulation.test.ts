/**
 * A deterministic stand-in for a room with several listeners, to prove the pieces
 * work TOGETHER: the server's command rules (resolveRoomCommand + the revision
 * check of playbackCommandAction), the way messages are merged (newerPlayback), the
 * clock estimate and the follow plan (planFollow) that each browser runs once a
 * second. Nothing here touches a network or a real YouTube player: time is a number
 * that the test moves forward, each listener has its OWN clock error and message
 * delay, and the "player" is a small model that obeys load, play, pause and seek
 * the way YouTube's does (including a delay before a loaded video starts).
 *
 * What this proves: the logic converges and never goes backwards. What it does NOT
 * prove: how real YouTube players, real Realtime messages or real networks behave.
 * That needs real browsers (see docs/PHASE6_LISTENING_ENGINE.md).
 */
import { describe, expect, it } from "vitest";

import {
  estimateClockOffset,
  planFollow,
  type FollowAction,
  type FollowPlayerSnapshot,
  type PlayerStatus,
} from "@/lib/music/sources/follow";
import { resolveRoomCommand, type QueueRef, type RoomCommand } from "@/lib/music/sources/playback-commands";
import { computePositionMs, createInitialPlaybackState, type SyncedPlaybackState } from "@/lib/music/sync";
import { toSyncedState } from "@/lib/rooms/mappers";
import { newerPlayback } from "@/lib/rooms/merge";
import type { LivePlayback } from "@/lib/rooms/types";

const QUEUE: readonly QueueRef[] = [
  { id: "item-1", providerItemId: "videoAAAAAA" },
  { id: "item-2", providerItemId: "videoBBBBBB" },
  { id: "item-3", providerItemId: "videoSHORT1" },
];
const LENGTH: Record<string, number> = { videoAAAAAA: 200_000, videoBBBBBB: 200_000, videoSHORT1: 12_000 };

/** How far apart two listeners may be once things have settled (the app corrects a gap of a second or more). */
const SETTLED_MS = 1_100;
/** A listener should be this close after it has just caught up (clock estimate error + a tick of drift). */
const CLOSE_MS = 1_300;

const INITIAL: LivePlayback = {
  revision: 0,
  queueItemId: null,
  providerItemId: null,
  status: "paused",
  positionMs: 0,
  anchorServerTimeMs: 0,
  updatedBy: null,
  repeatMode: "off",
};

/** What YouTube's player does, in a small model. `t` is true time. */
class FakePlayer {
  loadedVideoId: string | null = null;
  private status: "playing" | "paused" = "paused";
  private base = 0;
  private startsAt = 0;

  constructor(private readonly startDelayMs: number) {}

  private duration() {
    return this.loadedVideoId ? (LENGTH[this.loadedVideoId] ?? 0) : 0;
  }
  positionMs(t: number): number {
    if (this.status === "playing") return Math.min(this.duration(), t >= this.startsAt ? this.base + (t - this.startsAt) : this.base);
    return this.base;
  }
  statusAt(t: number): PlayerStatus {
    if (this.loadedVideoId === null) return "unstarted";
    if (this.status === "paused") return "paused";
    if (t < this.startsAt) return "buffering";
    return this.positionMs(t) >= this.duration() ? "ended" : "playing";
  }
  snapshot(t: number): FollowPlayerSnapshot {
    return { loadedVideoId: this.loadedVideoId, status: this.statusAt(t), positionMs: this.positionMs(t), durationMs: this.duration() || undefined };
  }
  act(action: FollowAction, t: number) {
    switch (action.type) {
      case "load":
        this.loadedVideoId = action.videoId;
        this.base = action.startMs;
        this.status = action.autoplay ? "playing" : "paused";
        this.startsAt = t + this.startDelayMs; // the video takes a moment to start
        break;
      case "play":
        if (this.statusAt(t) === "ended") this.base = 0;
        else this.base = this.positionMs(t);
        this.status = "playing";
        this.startsAt = t;
        break;
      case "pause":
        this.base = this.positionMs(t);
        this.status = "paused";
        break;
      case "seek":
        this.base = action.toMs;
        if (this.status === "playing") this.startsAt = t;
        break;
    }
  }
}

/** The room's server. True time is its time. Mirrors playbackCommandAction: revision check, then the rules. */
class Server {
  playback: LivePlayback = INITIAL;
  /** The part of the shared state the rules need. */
  private synced(): SyncedPlaybackState {
    return this.playback.revision === 0 ? createInitialPlaybackState(0) : toSyncedState(this.playback, "youtube");
  }
  command(command: RoomCommand, expectedRevision: number, actorId: string, t: number): { ok: true; playback: LivePlayback } | { ok: false } {
    if (this.playback.revision !== expectedRevision) return { ok: false };
    const resolved = resolveRoomCommand({
      command,
      state: this.synced(),
      currentItemId: this.playback.queueItemId,
      queue: QUEUE,
      source: "youtube",
      serverNowMs: t,
      actorId,
      repeatMode: this.playback.repeatMode,
    });
    if (resolved.kind === "rejected") return { ok: false };
    if (resolved.kind === "update") {
      this.playback = {
        revision: resolved.state.revision,
        queueItemId: resolved.queueItemId,
        providerItemId: resolved.providerItemId,
        status: resolved.state.status,
        positionMs: Math.round(resolved.state.positionMs),
        anchorServerTimeMs: Math.round(resolved.state.anchorServerTimeMs),
        updatedBy: actorId,
        repeatMode: resolved.repeatMode,
      };
    }
    return { ok: true, playback: this.playback };
  }
  /** Where the shared state says the song is, at true time `t`. */
  expectedMs(t: number): number {
    const duration = this.playback.providerItemId ? LENGTH[this.playback.providerItemId] : undefined;
    return this.playback.revision === 0 ? 0 : computePositionMs(toSyncedState(this.playback, "youtube"), t, duration);
  }
}

class Listener {
  readonly player: FakePlayer;
  playback: LivePlayback | null = null;
  /** Every revision this listener held, in order: it must never go down. */
  readonly history: number[] = [];
  following = true;
  online = true;
  private offsetMs = 0;
  private lastTick = -1_000_000;
  private lastActionAt = -1_000_000;
  private advanceSentFor = -1;

  constructor(
    readonly name: string,
    private readonly world: World,
    /** This device's clock is ahead (+) or behind (-) true time by this much. */
    readonly clockErrorMs: number,
    /** How long a message takes to reach this device. */
    readonly downMs: number,
    readonly upMs: number,
    readonly isManager: boolean,
    startDelayMs = 400,
  ) {
    this.player = new FakePlayer(startDelayMs);
    this.syncClock();
  }

  private local(t: number) {
    return t + this.clockErrorMs;
  }

  /** A few clock samples, as the page takes them; the shortest round trip wins. */
  private syncClock() {
    const t0 = this.world.t;
    const samples = [0, 1, 2].map((n) => {
      const sent = t0 + n * 50;
      return { clientSentMs: this.local(sent), serverMs: sent + this.upMs, clientReceivedMs: this.local(sent + this.upMs + this.downMs) };
    });
    this.offsetMs = estimateClockOffset(samples)!.offsetMs;
  }

  receive(incoming: LivePlayback) {
    if (!this.online) return; // a dropped connection loses the message
    this.playback = newerPlayback(this.playback, incoming);
    this.history.push(this.playback?.revision ?? 0);
  }

  /** Reading the whole room again (a refetch): gets whatever the server has now. */
  refetch() {
    const current = this.world.server.playback;
    this.world.after(this.upMs + this.downMs, () => this.receive(current));
  }

  /** The host or a moderator presses a button. */
  press(command: RoomCommand) {
    const sentAt = this.world.t;
    const expected = this.playback?.revision ?? 0;
    this.world.after(this.upMs, () => {
      const result = this.world.server.command(command, expected, this.name, this.world.t);
      if (result.ok) {
        this.world.broadcast(result.playback);
        this.world.after(this.downMs, () => this.receive(result.playback));
      } else {
        this.world.after(this.downMs, () => this.refetch());
      }
    });
    return sentAt;
  }

  /** What the page does every second. */
  tick(t: number) {
    if (t - this.lastTick < 1000) return;
    this.lastTick = t;
    const playback = this.playback;
    if (!playback || !this.following) return;
    if (t - this.lastActionAt < 1500) return;

    const snapshot = this.player.snapshot(t);
    const actions = planFollow({
      state: toSyncedState(playback, "youtube"),
      serverNowMs: this.local(t) + this.offsetMs,
      visible: true,
      player: snapshot,
    });
    if (actions.length > 0) {
      this.lastActionAt = t;
      for (const action of actions) this.player.act(action, t);
    }
    // The host's player reaching the end moves the room on, once per state of the room.
    if (
      this.isManager &&
      snapshot.status === "ended" &&
      playback.queueItemId &&
      playback.providerItemId === snapshot.loadedVideoId &&
      this.advanceSentFor !== playback.revision
    ) {
      this.advanceSentFor = playback.revision;
      this.press({ type: "advance", itemId: playback.queueItemId });
    }
  }

  /** How far this listener is from where the room says the song is. */
  errorMs(t: number): number {
    return Math.abs(this.player.positionMs(t) - this.world.server.expectedMs(t));
  }
}

class World {
  t = 0;
  readonly server = new Server();
  readonly listeners: Listener[] = [];
  private queue: { at: number; seq: number; run: () => void }[] = [];
  private seq = 0;

  after(delayMs: number, run: () => void) {
    this.queue.push({ at: this.t + delayMs, seq: this.seq++, run });
  }
  /** The live channel: every OTHER listener who is online hears about it after their own delay. */
  broadcast(playback: LivePlayback, skip?: string) {
    for (const listener of this.listeners) {
      if (listener.name === skip) continue;
      this.after(listener.downMs, () => listener.receive(playback));
    }
  }
  add(listener: Listener) {
    this.listeners.push(listener);
    return listener;
  }
  run(forMs: number, stepMs = 100) {
    const end = this.t + forMs;
    while (this.t < end) {
      this.t += stepMs;
      const due = this.queue.filter((event) => event.at <= this.t).sort((a, b) => a.at - b.at || a.seq - b.seq);
      this.queue = this.queue.filter((event) => event.at > this.t);
      for (const event of due) event.run();
      for (const listener of this.listeners) listener.tick(this.t);
    }
  }
}

/** A host and two listeners with very different clocks and connections. */
function room() {
  const world = new World();
  const host = world.add(new Listener("host", world, +2_000, 60, 60, true));
  const ana = world.add(new Listener("ana", world, +5_000, 80, 80, false));
  const ben = world.add(new Listener("ben", world, -3_000, 600, 600, false, 1_200));
  return { world, host, ana, ben, all: [host, ana, ben] };
}

const settle = (world: World) => world.run(8_000);

describe("a room with listeners whose clocks and connections differ", () => {
  it("everyone ends up on the same song and place after the host presses play", () => {
    const { world, host, all } = room();
    host.press({ type: "load", itemId: "item-1" });
    settle(world);
    for (const listener of all) {
      expect(listener.player.loadedVideoId, listener.name).toBe("videoAAAAAA");
      expect(listener.player.statusAt(world.t), listener.name).toBe("playing");
      expect(listener.errorMs(world.t), listener.name).toBeLessThan(SETTLED_MS);
    }
  });

  it("keeps everyone together over a long stretch of playing", () => {
    const { world, host, all } = room();
    host.press({ type: "load", itemId: "item-1" });
    settle(world);
    for (let minute = 0; minute < 3; minute += 1) {
      world.run(20_000);
      for (const listener of all) expect(listener.errorMs(world.t), `${listener.name} at ${world.t}`).toBeLessThan(SETTLED_MS);
    }
  });

  it("pauses everyone at the same place", () => {
    const { world, host, ana, ben, all } = room();
    host.press({ type: "load", itemId: "item-1" });
    settle(world);
    host.press({ type: "pause" });
    world.run(6_000);
    for (const listener of all) {
      expect(listener.player.statusAt(world.t), listener.name).toBe("paused");
    }
    // They stopped within a moment of each other and of the saved position.
    expect(Math.abs(ana.player.positionMs(world.t) - host.player.positionMs(world.t))).toBeLessThan(CLOSE_MS);
    expect(Math.abs(ben.player.positionMs(world.t) - host.player.positionMs(world.t))).toBeLessThan(CLOSE_MS);
    expect(Math.abs(host.player.positionMs(world.t) - world.server.playback.positionMs)).toBeLessThan(CLOSE_MS);
  });

  it("resumes everyone from where it paused", () => {
    const { world, host, all } = room();
    host.press({ type: "load", itemId: "item-1" });
    settle(world);
    host.press({ type: "pause" });
    world.run(10_000);
    host.press({ type: "play" });
    world.run(8_000);
    for (const listener of all) {
      expect(listener.player.statusAt(world.t), listener.name).toBe("playing");
      expect(listener.errorMs(world.t), listener.name).toBeLessThan(SETTLED_MS);
    }
    // 10 s of pause did not count as play time: the song is about 8 s + 8 s + a little in, not 26 s.
    expect(world.server.expectedMs(world.t)).toBeLessThan(25_000);
  });

  it("moves everyone when the host seeks", () => {
    const { world, host, all } = room();
    host.press({ type: "load", itemId: "item-1" });
    settle(world);
    host.press({ type: "seek", positionMs: 120_000 });
    world.run(8_000);
    for (const listener of all) {
      expect(listener.player.positionMs(world.t), listener.name).toBeGreaterThan(120_000);
      expect(listener.errorMs(world.t), listener.name).toBeLessThan(SETTLED_MS);
    }
  });

  it("moves paused listeners to the new place when the host seeks while paused", () => {
    const { world, host, all } = room();
    host.press({ type: "load", itemId: "item-1" });
    settle(world);
    host.press({ type: "pause" });
    world.run(6_000);
    host.press({ type: "seek", positionMs: 100_000 });
    world.run(8_000);
    for (const listener of all) {
      expect(listener.player.statusAt(world.t), listener.name).toBe("paused");
      expect(Math.abs(listener.player.positionMs(world.t) - 100_000), listener.name).toBeLessThan(600);
    }
  });

  it("opens a paused room paused, at the saved place", () => {
    const { world, host } = room();
    host.press({ type: "load", itemId: "item-1" });
    settle(world);
    host.press({ type: "seek", positionMs: 75_000 });
    world.run(3_000);
    host.press({ type: "pause" });
    world.run(5_000);
    const late = world.add(new Listener("late", world, +20_000, 200, 200, false));
    late.refetch();
    world.run(6_000);
    expect(late.player.loadedVideoId).toBe("videoAAAAAA");
    expect(late.player.statusAt(world.t)).toBe("paused");
    expect(Math.abs(late.player.positionMs(world.t) - world.server.playback.positionMs)).toBeLessThan(600);
  });

  it("moves everyone to the next song, and back to the previous one", () => {
    const { world, host, all } = room();
    host.press({ type: "load", itemId: "item-1" });
    settle(world);
    host.press({ type: "next" });
    settle(world);
    for (const listener of all) {
      expect(listener.player.loadedVideoId, listener.name).toBe("videoBBBBBB");
      expect(listener.errorMs(world.t), listener.name).toBeLessThan(SETTLED_MS);
    }
    world.run(2_000); // "previous" within the first seconds of a song goes back a song
    host.press({ type: "previous" });
    settle(world);
    // The song had played for about 10 s by now, so previous RESTARTS it.
    for (const listener of all) {
      expect(listener.player.loadedVideoId, listener.name).toBe("videoBBBBBB");
      expect(listener.player.positionMs(world.t), listener.name).toBeLessThan(15_000);
      expect(listener.errorMs(world.t), listener.name).toBeLessThan(SETTLED_MS);
    }
  });

  it("brings someone who joins late to the right place", () => {
    const { world, host } = room();
    host.press({ type: "load", itemId: "item-1" });
    settle(world);
    world.run(50_000);
    const late = world.add(new Listener("late", world, -9_000, 150, 150, false));
    late.refetch(); // opening the room reads its state
    world.run(6_000);
    expect(late.player.loadedVideoId).toBe("videoAAAAAA");
    expect(late.player.positionMs(world.t)).toBeGreaterThan(55_000);
    expect(late.errorMs(world.t)).toBeLessThan(SETTLED_MS);
  });

  it("brings someone back after a dropped connection, even if the host changed a lot meanwhile", () => {
    const { world, host, ben, ana } = room();
    host.press({ type: "load", itemId: "item-1" });
    settle(world);
    ben.online = false; // ben's connection drops: he hears nothing
    world.run(2_000);
    host.press({ type: "seek", positionMs: 60_000 });
    world.run(4_000);
    host.press({ type: "pause" });
    world.run(4_000);
    host.press({ type: "next" });
    world.run(10_000);
    expect(ben.player.loadedVideoId).toBe("videoAAAAAA"); // still on the old song: he knows nothing
    expect(ana.player.loadedVideoId).toBe("videoBBBBBB");
    ben.online = true; // the connection is back: the page re-reads the room
    ben.refetch();
    world.run(8_000);
    expect(ben.player.loadedVideoId).toBe("videoBBBBBB");
    expect(ben.errorMs(world.t)).toBeLessThan(SETTLED_MS);
  });

  it("leaves a listener who is not following alone", () => {
    const { world, host, ana } = room();
    host.press({ type: "load", itemId: "item-1" });
    settle(world);
    ana.following = false;
    host.press({ type: "load", itemId: "item-2" });
    settle(world);
    expect(ana.player.loadedVideoId).toBe("videoAAAAAA");
    ana.following = true;
    world.run(6_000);
    expect(ana.player.loadedVideoId).toBe("videoBBBBBB");
  });
});

describe("messages that arrive late, twice or out of order", () => {
  it("never takes a listener's revision backwards", () => {
    const { world, host, all } = room();
    host.press({ type: "load", itemId: "item-1" });
    settle(world);
    // Ben's slow connection means several of these reach him in a bunch.
    for (const command of [{ type: "pause" }, { type: "play" }, { type: "seek", positionMs: 40_000 }, { type: "next" }] as const) {
      host.press(command);
      world.run(300);
    }
    world.run(10_000);
    for (const listener of all) {
      const history = listener.history;
      for (let index = 1; index < history.length; index += 1) {
        expect(history[index]!, `${listener.name} step ${index}`).toBeGreaterThanOrEqual(history[index - 1]!);
      }
    }
    for (const listener of all) expect(listener.playback?.revision).toBe(world.server.playback.revision);
  });

  it("ignores an old copy of the state that turns up after a newer one", () => {
    const { world, host, ana } = room();
    host.press({ type: "load", itemId: "item-1" });
    settle(world);
    const old = world.server.playback; // revision 1
    host.press({ type: "pause" });
    world.run(2_000);
    const newest = world.server.playback;
    ana.receive(old); // a delayed message from the past arrives now
    expect(ana.playback).toEqual(newest);
    ana.receive(newest); // and a repeated one changes nothing
    expect(ana.playback).toEqual(newest);
  });
});

describe("two people pressing at the same moment", () => {
  it("applies one and tells the other to catch up, without losing or doubling a change", () => {
    const world = new World();
    const hostA = world.add(new Listener("host", world, 0, 60, 60, true));
    const mod = world.add(new Listener("mod", world, 1_500, 90, 90, true));
    const guest = world.add(new Listener("guest", world, -800, 120, 120, false));
    hostA.press({ type: "load", itemId: "item-1" });
    world.run(8_000);
    const before = world.server.playback.revision;
    // Both look at the same revision and press different things at the same time.
    hostA.press({ type: "seek", positionMs: 90_000 });
    mod.press({ type: "pause" });
    world.run(8_000);
    // Exactly one of the two changes was applied (the other was a conflict), then everyone agrees.
    expect(world.server.playback.revision).toBe(before + 1);
    for (const listener of [hostA, mod, guest]) {
      expect(listener.playback?.revision, listener.name).toBe(world.server.playback.revision);
      expect(listener.errorMs(world.t), listener.name).toBeLessThan(SETTLED_MS);
    }
  });
});

describe("repeat and the end of a song", () => {
  it("moves everyone to the next song when one ends (repeat off)", () => {
    const { world, host, all } = room();
    host.press({ type: "load", itemId: "item-3" }); // the short, 12 s song
    world.run(30_000);
    // item-3 is the last in the queue: the room stopped, paused and unloaded.
    expect(world.server.playback.queueItemId).toBeNull();
    for (const listener of all) expect(listener.playback?.revision, listener.name).toBe(world.server.playback.revision);
    for (const listener of all) expect(listener.player.statusAt(world.t), listener.name).not.toBe("playing");
  });

  it("plays the same song over and over with repeat on one song", () => {
    const { world, host, all } = room();
    host.press({ type: "load", itemId: "item-3" });
    world.run(2_000);
    host.press({ type: "repeat", mode: "one" });
    world.run(60_000); // five times round
    expect(world.server.playback.queueItemId).toBe("item-3");
    expect(world.server.playback.status).toBe("playing");
    expect(world.server.playback.revision).toBeGreaterThan(4); // it restarted several times
    for (const listener of all) {
      expect(listener.player.loadedVideoId, listener.name).toBe("videoSHORT1");
      expect(listener.playback?.revision, listener.name).toBe(world.server.playback.revision);
    }
  });

  it("starts the queue again from the top with repeat on the whole queue", () => {
    const { world, host, all } = room();
    host.press({ type: "load", itemId: "item-3" });
    world.run(2_000);
    host.press({ type: "repeat", mode: "all" });
    world.run(30_000);
    expect(world.server.playback.queueItemId).not.toBeNull();
    // After the short last song ended it went to item-1, which is 200 s long: still playing it.
    expect(world.server.playback.queueItemId).toBe("item-1");
    for (const listener of all) {
      expect(listener.player.loadedVideoId, listener.name).toBe("videoAAAAAA");
      expect(listener.errorMs(world.t), listener.name).toBeLessThan(SETTLED_MS);
    }
  });

  it("shares the repeat mode with everyone", () => {
    const { world, host, all } = room();
    host.press({ type: "load", itemId: "item-1" });
    settle(world);
    host.press({ type: "repeat", mode: "all" });
    world.run(3_000);
    for (const listener of all) expect(listener.playback?.repeatMode, listener.name).toBe("all");
  });
});
