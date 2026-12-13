/**
 * What a host's button press means for the room's shared playback state.
 *
 * The state itself (a position anchored to a server time) and the basic
 * commands live in src/lib/music/sync.ts. This adds the room-level commands
 * that need the queue ("play this item", "next") and decides, WITHOUT touching
 * a database or a clock, what the next state should be. The server action then
 * writes it with a revision check.
 */
import {
  applyPlaybackCommand,
  type SyncedPlaybackState,
} from "../sync";
import type { MusicSourceId } from "./capabilities";

export type RoomCommand =
  | { readonly type: "load"; readonly itemId: string; readonly autoplay?: boolean }
  | { readonly type: "play" }
  | { readonly type: "pause" }
  | { readonly type: "seek"; readonly positionMs: number }
  | { readonly type: "next" };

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
    }
  | { readonly kind: "rejected"; readonly message: string };

export function resolveRoomCommand(input: {
  readonly command: RoomCommand;
  readonly state: SyncedPlaybackState;
  /** The queue row currently loaded, if any. */
  readonly currentItemId: string | null;
  /** The whole queue, oldest first. */
  readonly queue: readonly QueueRef[];
  readonly source: MusicSourceId;
  readonly serverNowMs: number;
  readonly actorId: string;
}): ResolvedCommand {
  const { command, state, currentItemId, queue, source, serverNowMs, actorId } = input;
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
  });

  switch (command.type) {
    case "load": {
      const item = queue.find((candidate) => candidate.id === command.itemId);
      if (!item) return { kind: "rejected", message: "That item is no longer in the queue." };
      return load(item, command.autoplay ?? true);
    }

    case "next": {
      const index = queue.findIndex((candidate) => candidate.id === currentItemId);
      const following = queue[index + 1]; // index -1 (nothing loaded) gives the first item
      if (following) return load(following, true);
      if (state.track === null) return { kind: "noop" };
      // End of the queue: unload, paused at the start.
      return {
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
      };
    }
  }
}
