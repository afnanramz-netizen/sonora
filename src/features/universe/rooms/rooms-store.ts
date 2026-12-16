import type { RoomIdentity } from "../types";
import { INITIAL_ROOMS, type RoomsState, type Viewer } from "./adapter";

/** Holds the room list for the universe, so the page and the 3D scene read the same data. */
export interface RoomsSnapshot extends RoomsState {
  /** The room chosen in each environment's panel (else the first is shown). */
  readonly picked: Partial<Record<RoomIdentity, string>>;
}

export function createRoomsStore() {
  let snapshot: RoomsSnapshot = { ...INITIAL_ROOMS, picked: {} };
  let loadedAt = 0;
  let reloader: (() => void) | null = null;
  const listeners = new Set<() => void>();
  const set = (next: Partial<RoomsSnapshot>) => {
    snapshot = { ...snapshot, ...next };
    for (const listener of listeners) listener();
  };

  return {
    get: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    setViewer(viewer: Viewer) {
      if (viewer !== snapshot.viewer) set(viewer === "member" ? { viewer } : { viewer, phase: "idle", page: null, failure: null });
    },
    /** The list hook reports here each time it changes. */
    setData(data: Pick<RoomsState, "phase" | "page" | "failure">, reload: () => void, now: number) {
      reloader = reload;
      if (data.phase === "ready") loadedAt = now;
      set(data);
    },
    pick(identity: RoomIdentity, roomId: string) {
      set({ picked: { ...snapshot.picked, [identity]: roomId } });
    },
    reload() {
      reloader?.();
    },
    /** Asks again only if the list is older than `maxAgeMs` and nothing is already loading. */
    refreshIfStale(maxAgeMs: number, now: number) {
      if (snapshot.viewer === "member" && snapshot.phase !== "loading" && now - loadedAt > maxAgeMs) reloader?.();
    },
  };
}

export type RoomsStore = ReturnType<typeof createRoomsStore>;
