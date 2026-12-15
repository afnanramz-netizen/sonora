import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { screenReading } from "@/features/screen/diagnostics";
import { IDLE_SCREEN } from "@/features/screen/screen-controller";
import { voiceReading } from "@/features/voice/diagnostics";
import { IDLE_VOICE } from "@/features/voice/voice-controller";
import { LiveShare } from "@/features/live-rooms/hooks/live-share";
import type { LiveConfig, LiveConnection } from "@/features/live-rooms/hooks/live-client";
import { sanitizeReading } from "@/lib/observability/diagnostics";
import * as reportModule from "@/lib/observability/report";
import { libraryFailure } from "@/lib/library/failure";
import { chatFailure } from "@/lib/messaging/route-support";
import { playlistFailure } from "@/lib/playlists/failure";
import { roomFailure } from "@/lib/rooms/failures";
import { socialFailure } from "@/lib/social/failures";

describe("what voice and screen sharing tell an error report", () => {
  it("is only counts, flags and one-word states, and survives the sanitizer unchanged", () => {
    const voice = voiceReading({ voice: IDLE_VOICE, peek: null, availability: "ok" });
    expect(voice).toEqual({ phase: "idle", summary: "alone", people: 0, relay: false, error: "none", mic: "off", blocked: false, availability: "ok" });
    expect(sanitizeReading(voice)).toEqual(voice);

    const screen = screenReading({ screen: IDLE_SCREEN, availability: "ok" });
    expect(screen).toMatchObject({ sharing: false, viewers: 0, problem: false, availability: "ok" });
    expect(sanitizeReading(screen)).toEqual(screen);
  });

  it("carries no names, ids or text even when people are present", () => {
    const reading = voiceReading({
      voice: {
        ...IDLE_VOICE,
        phase: "active",
        participants: [
          { userId: "11111111-1111-4111-8111-111111111111", sessionId: "s", isMe: true, muted: false, listenOnly: false, joinedAt: "x", name: "Sam Smith" } as never,
          { userId: "22222222-2222-4222-8222-222222222222", sessionId: "t", isMe: false, muted: true, listenOnly: false, joinedAt: "y", name: "Alex" } as never,
        ],
        error: { kind: "network", message: "Could not reach sam@example.com" },
      },
      peek: null,
      availability: "ok",
    });
    expect(reading).toMatchObject({ people: 2, error: "network" });
    expect(JSON.stringify(reading)).not.toMatch(/Sam|Alex|example|1111/);
  });
});

describe("the shared live connection's counts and states", () => {
  const CONFIG: LiveConfig = { supabaseUrl: "https://p.example.co", publishableKey: "k", viewerId: "me" };

  it("reports none before anything is open, then connections, holders, channels and the socket's state", async () => {
    let channels = 0;
    let state: unknown = "open";
    const connection = {
      client: { getChannels: () => new Array(channels).fill({}), realtime: { connectionState: () => state } },
      currentToken: () => null,
      close: () => {},
    } as unknown as LiveConnection;
    const share = new LiveShare(async () => connection);
    expect(share.diagnostics()).toEqual({ connections: 0, holders: 0, channels: 0, socket: "none" });

    const opening = share.open(CONFIG);
    expect(share.diagnostics()).toEqual({ connections: 1, holders: 1, channels: 0, socket: "opening" });
    const lease = await opening;
    await share.open(CONFIG);
    channels = 5;
    expect(share.diagnostics()).toEqual({ connections: 1, holders: 2, channels: 5, socket: "open" });
    state = "CLOSED";
    expect(share.diagnostics().socket).toBe("closed");
    state = 7;
    expect(share.diagnostics().socket).toBe("unknown");
    lease.close();
  });

  it("never throws if the client cannot say", async () => {
    const share = new LiveShare(async () => ({ client: {}, currentToken: () => null, close: () => {} }) as unknown as LiveConnection);
    await share.open(CONFIG);
    expect(share.diagnostics()).toMatchObject({ connections: 1, channels: 0, socket: "unknown" });
  });
});

describe("unexpected failures are reported, normal answers are not", () => {
  let report: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    report = vi.spyOn(reportModule, "reportError").mockImplementation(() => {});
  });
  afterEach(() => report.mockRestore());

  const unknown = { code: "XX000", message: 'internal error near "secret@example.com"' };

  it("reports an unknown database error from the rooms, social, playlists, library and chat mappers, naming the operation", () => {
    roomFailure(unknown, "Your rooms could not be loaded. Try again in a moment.");
    expect(report).toHaveBeenLastCalledWith(unknown, "failure.rooms", { op: "your_rooms_could_not_be_loaded_try_again" });
    socialFailure(unknown, "Your friends could not be loaded.");
    expect(report).toHaveBeenLastCalledWith(unknown, "failure.rooms", { op: "your_friends_could_not_be_loaded" });
    playlistFailure(unknown, "Playlist trouble.");
    expect(report).toHaveBeenLastCalledWith(unknown, "failure.playlists", { op: "playlist_trouble" });
    libraryFailure(unknown, "Library trouble.");
    expect(report).toHaveBeenLastCalledWith(unknown, "failure.library", { op: "library_trouble" });
    chatFailure(new Error("something nobody expected"));
    expect(report).toHaveBeenLastCalledWith(expect.any(Error), "failure.chat");
    expect(report).toHaveBeenCalledTimes(5);
  });

  it("does not report the normal answers: full room, not allowed, not set up, rate limited, too long", () => {
    roomFailure({ message: "room_full" }, "x");
    roomFailure({ code: "42501" }, "x");
    roomFailure({ message: "not_signed_in" }, "x");
    socialFailure({ code: "PGRST202" }, "x");
    socialFailure({ code: "54000" }, "x");
    playlistFailure({ message: "playlist_not_found" }, "x");
    libraryFailure({ code: "42P01" }, "x");
    libraryFailure({ message: "too_many_liked_tracks" }, "x");
    chatFailure({ message: "not_allowed" });
    chatFailure({ message: "too_long" });
    expect(report).not.toHaveBeenCalled();
  });

  it("still returns the same plain failure to the person", () => {
    expect(roomFailure(unknown, "Your rooms could not be loaded.")).toEqual({ ok: false, error: { code: "internal", message: "Your rooms could not be loaded." } });
  });
});
