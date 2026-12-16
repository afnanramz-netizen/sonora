import type { RoomIdentity } from "../types";
import { createRotation, reset, turnBy, type Rotation } from "./rotation";
import { sameTarget, type Target } from "./targets";

/**
 * The one place that knows what the visitor is doing in the universe. The page (panels, cursor, buttons) listens
 * for changes; the 3D reads it every frame without re-rendering anything. Numbers that change continuously
 * (turning, the pointer) are plain fields that notify no one.
 */
export interface InteractionState {
  readonly hover: Target | null;
  readonly selected: RoomIdentity | null;
  /** A room whose button has keyboard focus. */
  readonly focus: RoomIdentity | null;
  readonly dragging: boolean;
  /** true once the 3D is drawn (not the still picture): only then can anything be turned. */
  readonly live3D: boolean;
  /**
   * true while 3D is being drawn or is on its way; false where there will be none (no graphics chip, data saving,
   * an error); null until the stage has looked at the device.
   */
  readonly coming3D: boolean | null;
}

/** `coreLimit`: how far the centre may be turned, in radians (the home page's music core turns freely). */
export function createInteractionStore(coreLimit = Number.POSITIVE_INFINITY) {
  let state: InteractionState = { hover: null, selected: null, focus: null, dragging: false, live3D: false, coming3D: null };
  const listeners = new Set<() => void>();
  const rotations: Record<RoomIdentity | "core", Rotation> = {
    midnight: createRotation(),
    pulse: createRotation(),
    lounge: createRotation(),
    core: createRotation(coreLimit),
  };
  /** When each room was last opened (or the core last clicked), for the ripples; 0 = never. */
  const pulses: Record<RoomIdentity | "core", number> = { midnight: 0, pulse: 0, lounge: 0, core: 0 };

  function set(next: Partial<InteractionState>) {
    const merged = { ...state, ...next };
    if (merged.selected === state.selected && merged.focus === state.focus && merged.dragging === state.dragging && merged.live3D === state.live3D && merged.coming3D === state.coming3D && sameTarget(merged.hover, state.hover)) return;
    state = merged;
    for (const listener of listeners) listener();
  }

  return {
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    rotations,
    pulses,
    hover: (target: Target | null) => set({ hover: target }),
    select: (room: RoomIdentity | null) => {
      if (room && room !== state.selected) pulses[room] = performance.now();
      set({ selected: room });
    },
    focus: (room: RoomIdentity | null) => set({ focus: room }),
    dragging: (value: boolean) => set({ dragging: value }),
    drawn: (live3D: boolean) => set({ live3D }),
    expect: (coming3D: boolean) => set({ coming3D }),
    /** The music core answers a click with a surge of its waves. */
    burst: () => void (pulses.core = performance.now()),
    turn(room: RoomIdentity | "core", radians: number) {
      turnBy(rotations[room], radians);
      for (const listener of listeners) listener();
    },
    resetView(room: RoomIdentity | "core", instantly: boolean) {
      reset(rotations[room], instantly);
      for (const listener of listeners) listener();
    },
  };
}

export type InteractionStore = ReturnType<typeof createInteractionStore>;

/** The room that should look awake: the one opened, else the one pointed at or focused. */
export function activeRoom(state: InteractionState): RoomIdentity | null {
  if (state.hover?.kind === "room" || state.hover?.kind === "person") return state.hover.room;
  return state.focus ?? state.selected;
}
