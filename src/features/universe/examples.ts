import type { RoomIdentity, RoomScene, ScenePerson } from "./types";

/**
 * The three example rooms of the Social Sound Universe. They are design examples, NOT real rooms: no names,
 * no listener counts, no tracks. Each "person" is a neutral placeholder that only fixes where a figure stands.
 */
function placeholders(room: RoomIdentity, count: number): ScenePerson[] {
  return Array.from({ length: count }, (_, i) => ({ id: `${room}-placeholder-${i + 1}`, name: null, username: null, avatarUrl: null }));
}

function example(identity: RoomIdentity, name: string, description: string, figures: number): RoomScene {
  return { id: `example-${identity}`, identity, name, description, people: placeholders(identity, figures), listeningNow: null, members: null, example: true };
}

export const EXAMPLE_ROOMS: readonly [RoomScene, RoomScene, RoomScene] = [
  example("midnight", "Midnight Sessions", "Late and unhurried. Silver light on a black mirror floor.", 5),
  example("lounge", "Acoustic Lounge", "Small and close. A curved wall, low seats and soft light.", 4),
  example("pulse", "Electronic Pulse", "Bright and rhythmic. Layered rings and moving light.", 8),
];
