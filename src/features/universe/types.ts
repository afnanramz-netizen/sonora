/**
 * What the 3D universe is allowed to know (Stage 2). The scene never talks to the database: it is handed
 * plain data like this and draws it. Stage 4 fills the same shapes from real rooms, using only what the
 * viewer may see (docs/sonora-redesign/PROJECT_AUDIT.md), so nothing here may be guessed or made up:
 * an unknown count is `null`, never 0, and a person without a name is a neutral placeholder.
 */
export type RoomIdentity = "midnight" | "pulse" | "lounge";

export interface ScenePerson {
  readonly id: string;
  /** null = a placeholder figure, not a person. */
  readonly name: string | null;
  readonly username: string | null;
  readonly avatarUrl: string | null;
  /** Why this person may be shown from outside the room. Absent on placeholders. */
  readonly relation?: "host" | "moderator" | "friend" | "member";
  /** Inside a room only: here right now (true or false), or unknown while the live connection is down (null). */
  readonly online?: boolean | null;
}

export interface RoomScene {
  readonly id: string;
  readonly identity: RoomIdentity;
  readonly name: string;
  readonly description: string;
  readonly people: readonly ScenePerson[];
  readonly listeningNow: number | null;
  readonly members: number | null;
  /** true = a design example. The page must say so. */
  readonly example: boolean;
}
