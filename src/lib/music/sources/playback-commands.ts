/**
 * What a host's button press means for the room's shared playback state.
 *
 * The state itself (a position anchored to a server time) and the basic
 * commands live in src/lib/music/sync.ts. This adds the room-level commands
 * that need the queue ("play this item", "next", "previous", "the song ended")
 * and the repeat mode, and decides, WITHOUT touching a database or a clock,
 * what the next state should be. The server action then writes it with a
 * revision check.
 */
import {
  applyPlaybackCommand,
  computePositionMs,
  type SyncedPlaybackState,
} from "../sync";
import type { MusicSourceId } from "./capabilities";

/** What happens when the song ends: nothing, the whole queue again, or this song again. */
export type RepeatMode = "off" | "all" | "one";

export const REPEAT_MODES: readonly RepeatMode[] = ["off", "all", "one"];

export function isRepeatMode(value: unknown): value is RepeatMode {
  return typeof value === "string" && (REPEAT_MODES as readonly string[]).includes(value);
}

/** The order the repeat button goes through. */
export function nextRepeatMode(mode: RepeatMode): RepeatMode {
  return mode === "off" ? "all" : mode === "all" ? "one" : "off";
}

/**
 * "Previous" restarts the song when it has played for longer than this, and goes
 * back a song when it has not (the way every music player does it).
 */
export const PREVIOUS_RESTART_AFTER_MS = 3000;

export type RoomCommand =
  | { readonly type: "load"; readonly itemId: string; readonly autoplay?: boolean }
  | { readonly type: "play" }
  | { readonly type: "pause" }
  | { readonly type: "seek"; readonly positionMs: number }
  /** The host pressed "next". Repeat one does not hold the room on this song. */
  | { readonly type: "next" }
  | { readonly type: "previous" }
  /**
   * The song named here ran to its end on someone's player. Repeat one plays it
   * again; otherwise the room moves on. Ignored if the room is no longer on that
   * song, so a late or doubled report changes nothing.
   */
  | { readonly type: "advance"; readonly itemId: string }
  | { readonly type: "repeat"; readonly mode: RepeatMode };

export interface QueueRef {
  readonly id: string;
  readonly providerItemId: string;
}

export type ResolvedCommand =
  | { readonly kind: "noop" }
  | {
      readonly kind: "update";
      readonly state: SyncedPlaybackState;
      /** The queue row now loaded, or null when nothing is. */
      readonly queueItemId: string | null;
      readonly providerItemId: string | null;
      /** The repeat mode after this command (written with every change). */
      readonly repeatMode: RepeatMode;
    }
  | { readonly kind: "rejected"; readonly message: string };

export function resolveRoomCommand(input: {
  readonly command: RoomCommand;
  readonly state: SyncedPlaybackState;
  /** The queue row currently loaded, if any. */
  readonly currentItemId: string | null;
  /** The whole queue, in play order. */
  readonly queue: readonly QueueRef[];
  readonly source: MusicSourceId;
  readonly serverNowMs: number;
  readonly actorId: string;
  /** The room's repeat mode now. Off when not given. */
  readonly repeatMode?: RepeatMode;
}): ResolvedCommand {
  const { command, state, currentItemId, queue, source, serverNowMs, actorId } = input;
  const repeatMode: RepeatMode = input.repeatMode ?? "off";
  const context = { serverNowMs, actorId };

  const load = (item: QueueRef, autoplay: boolean): ResolvedCommand => ({
    kind: "update",
    state: applyPlaybackCommand(
      state,
      { type: "load", track: { providerId: source, providerTrackId: item.providerItemId }, autoplay },
      context,
    ),
    queueItemId: item.id,
    providerItemId: item.providerItemId,
    repeatMode,
  });

  /** Nothing is loaded any more: unloaded, paused at the start. */
  const unload = (): ResolvedCommand => ({
    kind: "update",
    state: {
      ...state,
      track: null,
      status: "paused",
      positionMs: 0,
      revision: state.revision + 1,
      anchorServerTimeMs: serverNowMs,
      updatedBy: actorId,
    },
    queueItemId: null,
    providerItemId: null,
    repeatMode,
  });

  /** The song after the current one; the first song when nothing is loaded; none at the end. */
  const following = (): QueueRef | undefined => {
    const index = queue.findIndex((candidate) => candidate.id === currentItemId);
    return queue[index + 1]; // index -1 (nothing loaded) gives the first item
  };

  const moveOn = (): ResolvedCommand => {
    const after = following();
    if (after) return load(after, true);
    // The end of the queue: the whole queue again, or stop.
    if (repeatMode === "all" && queue.length > 0) return load(queue[0]!, true);
    if (state.track === null) return { kind: "noop" };
    return unload();
  };

  switch (command.type) {
    case "load": {
      const item = queue.find((candidate) => candidate.id === command.itemId);
      if (!item) return { kind: "rejected", message: "That item is no longer in the queue." };
      return load(item, command.autoplay ?? true);
    }

    case "next":
      return moveOn();

    case "advance": {
      // A report about a song the room has already left changes nothing.
      if (currentItemId === null || command.itemId !== currentItemId) return { kind: "noop" };
      if (repeatMode === "one") {
        const item = queue.find((candidate) => candidate.id === currentItemId);
        if (item) return load(item, true);
      }
      return moveOn();
    }

    case "previous": {
      if (state.track === null) return { kind: "noop" };
      const index = queue.findIndex((candidate) => candidate.id === currentItemId);
      const earlier = index > 0 ? queue[index - 1] : undefined;
      const playedMs = computePositionMs(state, serverNowMs);
      if (earlier && playedMs <= PREVIOUS_RESTART_AFTER_MS) return load(earlier, true);
      // Restart this song, keeping it playing or paused as it is. A paused song that
      // is already at the very start has nothing to restart: no change, no message.
      if (state.status === "paused" && playedMs === 0) return { kind: "noop" };
      const restarted = applyPlaybackCommand(state, { type: "seek", positionMs: 0 }, context);
      if (restarted === state) return { kind: "noop" };
      return {
        kind: "update",
        state: restarted,
        queueItemId: currentItemId,
        providerItemId: restarted.track?.providerTrackId ?? null,
        repeatMode,
      };
    }

    case "repeat": {
      if (command.mode === repeatMode) return { kind: "noop" };
      // Same song, same place: only the mode changes. The position is saved as of
      // now so the shared timeline stays exact.
      return {
        kind: "update",
        state: {
          ...state,
          positionMs: computePositionMs(state, serverNowMs),
          revision: state.revision + 1,
          anchorServerTimeMs: serverNowMs,
          updatedBy: actorId,
        },
        queueItemId: currentItemId,
        providerItemId: state.track?.providerTrackId ?? null,
        repeatMode: command.mode,
      };
    }

    case "play":
    case "pause":
    case "seek": {
      const next = applyPlaybackCommand(state, command, context);
      if (next === state) return { kind: "noop" };
      return {
        kind: "update",
        state: next,
        queueItemId: currentItemId,
        providerItemId: next.track?.providerTrackId ?? null,
        repeatMode,
      };
    }
  }
}
